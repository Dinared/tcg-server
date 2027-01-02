use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::sync::{Arc, Condvar, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use image::imageops::FilterType;
use ureq::Agent;
use url::Url;

use crate::sprites::{DecodedSprite, SpriteCache, decode_sprite_bytes};

pub const CARD_TEX_W: u32 = 512;
pub const CARD_TEX_H: u32 = 716;
pub const CARD_MIP_LEVELS: u32 = 8;
pub const INITIAL_CARD_LAYERS: u32 = 64;
pub const MAX_CARD_LAYERS: u32 = 256;
pub const MAT_MAX_W: u32 = 1024;
pub const MAT_MAX_H: u32 = 600;
pub const PORTRAIT_SIZE: u32 = 512;
pub const ART_MAX_SIZE: u32 = 512;
pub const MAX_MAT_TEXTURES: usize = 16;
pub const MAX_PORTRAIT_TEXTURES: usize = 32;
pub const MAX_ART_TEXTURES: usize = 128;
pub const MAX_UPLOADS_PER_FRAME: usize = 4;
const WORKER_COUNT: usize = 3;
const MAX_FETCH_BYTES: u64 = 12 * 1024 * 1024;
const MAX_RETRIES_202: u8 = 15;

#[derive(Copy, Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum TexturePriority {
    HandOrHover = 0,
    TableFace = 1,
    PileOrBackOrMat = 2,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash)]
pub enum TextureKind {
    CardFace,
    SharedBack,
    Playmat,
    Portrait,
    Art,
    Sprite,
}

#[derive(Clone, Debug)]
struct SlotState {
    url: String,
    kind: TextureKind,
    scope_epoch: u64,
    last_used_frame: u64,
}

/// Pure-CPU bounded slot allocator and revocation tracker for card-array textures.
pub struct TexturePoolIndex {
    capacity: u32,
    max_capacity: u32,
    slots: Vec<Option<SlotState>>,
    url_to_layer: HashMap<String, u32>,
    pub evicted_count: u64,
}

impl TexturePoolIndex {
    pub fn new(initial_capacity: u32, max_capacity: u32) -> Self {
        let cap = initial_capacity.max(1).min(max_capacity.max(1));
        Self {
            capacity: cap,
            max_capacity: max_capacity.max(cap),
            slots: vec![None; cap as usize],
            url_to_layer: HashMap::new(),
            evicted_count: 0,
        }
    }

    pub fn grow_to(&mut self, new_capacity: u32) {
        let target = new_capacity.min(self.max_capacity);
        if target <= self.capacity {
            return;
        }
        self.slots.resize(target as usize, None);
        self.capacity = target;
    }

    pub fn touch(&mut self, url: &str, frame_index: u64) -> Option<u32> {
        let &layer = self.url_to_layer.get(url)?;
        if let Some(slot) = self.slots.get_mut(layer as usize).and_then(Option::as_mut) {
            slot.last_used_frame = frame_index;
        }
        Some(layer)
    }

    pub fn contains(&self, url: &str) -> bool {
        self.url_to_layer.contains_key(url)
    }

    pub fn active_card_textures(&self) -> usize {
        self.slots
            .iter()
            .filter_map(Option::as_ref)
            .filter(|s| s.kind == TextureKind::CardFace)
            .count()
    }

    /// Removes every private `CardFace` slot and returns the layer indices to zero in VRAM.
    #[cfg(test)]
    pub fn clear_card_faces(&mut self) -> Vec<u32> {
        let mut freed = Vec::new();
        for (i, slot) in self.slots.iter_mut().enumerate() {
            if let Some(state) = slot
                && state.kind == TextureKind::CardFace
            {
                self.url_to_layer.remove(&state.url);
                *slot = None;
                self.evicted_count += 1;
                freed.push(i as u32);
            }
        }
        freed
    }

    /// Clears all slots across all kinds and returns every layer index that held data.
    pub fn clear_all(&mut self) -> Vec<u32> {
        let mut freed = Vec::new();
        for (i, slot) in self.slots.iter_mut().enumerate() {
            if let Some(state) = slot.take() {
                self.url_to_layer.remove(&state.url);
                if state.kind == TextureKind::CardFace {
                    self.evicted_count += 1;
                }
                freed.push(i as u32);
            }
        }
        freed
    }

    /// Immediately evicts any `CardFace` URL no longer present in `active_card_urls`.
    pub fn revoke_absent_card_faces(&mut self, active_card_urls: &HashSet<String>) -> Vec<u32> {
        let mut freed = Vec::new();
        for (i, slot) in self.slots.iter_mut().enumerate() {
            let should_evict = slot
                .as_ref()
                .is_some_and(|s| s.kind == TextureKind::CardFace && !active_card_urls.contains(&s.url));
            if should_evict && let Some(removed) = slot.take() {
                self.url_to_layer.remove(&removed.url);
                self.evicted_count += 1;
                freed.push(i as u32);
            }
        }
        freed
    }

    /// Allocates or reuses a layer. Returns `(layer, needs_grow_to_capacity)`.
    pub fn allocate(
        &mut self,
        url: String,
        kind: TextureKind,
        scope_epoch: u64,
        frame_index: u64,
    ) -> (u32, Option<u32>) {
        if let Some(&existing) = self.url_to_layer.get(&url) {
            if let Some(slot) = self.slots[existing as usize].as_mut() {
                slot.last_used_frame = frame_index;
                slot.scope_epoch = scope_epoch;
                slot.kind = kind;
            }
            return (existing, None);
        }

        if let Some(free_idx) = self.slots.iter().position(Option::is_none) {
            let layer = free_idx as u32;
            self.slots[free_idx] = Some(SlotState {
                url: url.clone(),
                kind,
                scope_epoch,
                last_used_frame: frame_index,
            });
            self.url_to_layer.insert(url, layer);
            return (layer, None);
        }

        if self.capacity < self.max_capacity {
            let next_cap = (self.capacity * 2).min(self.max_capacity);
            let layer = self.capacity;
            self.grow_to(next_cap);
            self.slots[layer as usize] = Some(SlotState {
                url: url.clone(),
                kind,
                scope_epoch,
                last_used_frame: frame_index,
            });
            self.url_to_layer.insert(url, layer);
            return (layer, Some(next_cap));
        }

        // Evict least-recently-used slot (prefer CardFace over SharedBack when tied).
        let (victim_idx, _) = self
            .slots
            .iter()
            .enumerate()
            .filter_map(|(i, s)| s.as_ref().map(|state| (i, state)))
            .min_by_key(|(_, state)| (state.kind != TextureKind::CardFace, state.last_used_frame))
            .expect("non-empty full slot pool");
        if let Some(old) = self.slots[victim_idx].take() {
            self.url_to_layer.remove(&old.url);
            if old.kind == TextureKind::CardFace {
                self.evicted_count += 1;
            }
        }
        let layer = victim_idx as u32;
        self.slots[victim_idx] = Some(SlotState {
            url: url.clone(),
            kind,
            scope_epoch,
            last_used_frame: frame_index,
        });
        self.url_to_layer.insert(url, layer);
        (layer, None)
    }
}

#[derive(Clone, Debug)]
struct FetchJob {
    priority: TexturePriority,
    seq: u64,
    ready_at: Instant,
    scope_epoch: u64,
    origin: String,
    url: String,
    kind: TextureKind,
    retries: u8,
}

impl PartialEq for FetchJob {
    fn eq(&self, other: &Self) -> bool {
        self.priority == other.priority && self.seq == other.seq
    }
}
impl Eq for FetchJob {}
impl PartialOrd for FetchJob {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for FetchJob {
    fn cmp(&self, other: &Self) -> Ordering {
        // Reverse order for BinaryHeap min-priority queue.
        other
            .priority
            .cmp(&self.priority)
            .then_with(|| other.seq.cmp(&self.seq))
    }
}

struct FetchQueueState {
    heap: BinaryHeap<FetchJob>,
    delayed: Vec<FetchJob>,
    pending_urls: HashSet<(TextureKind, String)>,
    active_card_urls: HashSet<String>,
    active_art_urls: HashSet<String>,
    active_sprite_urls: HashSet<String>,
    next_seq: u64,
    shutdown: bool,
}

impl FetchQueueState {
    fn new() -> Self {
        Self {
            heap: BinaryHeap::new(),
            delayed: Vec::new(),
            pending_urls: HashSet::new(),
            active_card_urls: HashSet::new(),
            active_art_urls: HashSet::new(),
            active_sprite_urls: HashSet::new(),
            next_seq: 0,
            shutdown: false,
        }
    }

    fn is_url_still_active(&self, kind: TextureKind, url: &str) -> bool {
        match kind {
            TextureKind::CardFace => self.active_card_urls.contains(url),
            TextureKind::Art => self.active_art_urls.contains(url),
            TextureKind::Sprite => self.active_sprite_urls.contains(url),
            TextureKind::SharedBack | TextureKind::Playmat | TextureKind::Portrait => true,
        }
    }

    fn enqueue(
        &mut self,
        scope_epoch: u64,
        origin: &str,
        url: String,
        priority: TexturePriority,
        kind: TextureKind,
    ) -> bool {
        let key = (kind, url.clone());
        if url.is_empty() || url == "/img/none" || self.pending_urls.contains(&key) {
            return false;
        }
        let seq = self.next_seq;
        self.next_seq += 1;
        self.pending_urls.insert(key);
        self.heap.push(FetchJob {
            priority,
            seq,
            ready_at: Instant::now(),
            scope_epoch,
            origin: origin.to_owned(),
            url,
            kind,
            retries: 0,
        });
        true
    }

    fn pop_ready(&mut self, current_epoch: u64) -> Option<FetchJob> {
        let now = Instant::now();
        let mut still_waiting = Vec::new();
        for job in std::mem::take(&mut self.delayed) {
            if job.scope_epoch != current_epoch || !self.is_url_still_active(job.kind, &job.url) {
                self.pending_urls.remove(&(job.kind, job.url));
            } else if job.ready_at <= now {
                self.heap.push(job);
            } else {
                still_waiting.push(job);
            }
        }
        self.delayed = still_waiting;

        while let Some(job) = self.heap.pop() {
            if job.scope_epoch != current_epoch || !self.is_url_still_active(job.kind, &job.url) {
                self.pending_urls.remove(&(job.kind, job.url));
                continue;
            }
            return Some(job);
        }
        None
    }

    fn next_delayed_wake(&self) -> Option<Duration> {
        let now = Instant::now();
        self.delayed
            .iter()
            .map(|j| j.ready_at.saturating_duration_since(now))
            .min()
    }

    fn clear_all(&mut self) {
        self.heap.clear();
        self.delayed.clear();
        self.pending_urls.clear();
        self.active_card_urls.clear();
        self.active_art_urls.clear();
        self.active_sprite_urls.clear();
    }

    fn revoke_absent_scoped(
        &mut self,
        active_cards: &HashSet<String>,
        active_arts: &HashSet<String>,
        active_sprites: &HashSet<String>,
    ) {
        self.active_card_urls = active_cards.clone();
        self.active_art_urls = active_arts.clone();
        self.active_sprite_urls = active_sprites.clone();
        self.pending_urls.retain(|(kind, url)| match kind {
            TextureKind::CardFace => active_cards.contains(url),
            TextureKind::Art => active_arts.contains(url),
            TextureKind::Sprite => active_sprites.contains(url),
            TextureKind::SharedBack | TextureKind::Playmat | TextureKind::Portrait => true,
        });
    }

    #[cfg(test)]
    fn revoke_absent(&mut self, active: &HashSet<String>) {
        self.revoke_absent_scoped(active, &HashSet::new(), &HashSet::new());
    }
}

enum FetchOutcome {
    Decoded {
        scope_epoch: u64,
        url: String,
        kind: TextureKind,
        mips: Vec<(u32, u32, Vec<u8>)>,
    },
    DecodedSprite {
        scope_epoch: u64,
        url: String,
        sprite: DecodedSprite,
    },
    Failed {
        scope_epoch: u64,
        url: String,
        kind: TextureKind,
    },
}

pub struct MatTexture {
    pub _texture: wgpu::Texture,
    pub bind_group: wgpu::BindGroup,
    width: u32,
    height: u32,
    last_used_frame: u64,
}

pub struct TextureCache {
    pool: TexturePoolIndex,
    card_array: wgpu::Texture,
    card_array_view: wgpu::TextureView,
    card_sampler: wgpu::Sampler,
    pub card_layout: wgpu::BindGroupLayout,
    pub card_bind_group: wgpu::BindGroup,
    zero_card_buf: Vec<u8>,

    pub mat_layout: wgpu::BindGroupLayout,
    mat_textures: HashMap<String, MatTexture>,
    portrait_textures: HashMap<String, MatTexture>,
    art_textures: HashMap<String, MatTexture>,
    pub sprites: SpriteCache,
    newly_ready_sprite_urls: Vec<String>,
    newly_failed_sprite_urls: Vec<String>,

    origin: String,
    scope_epoch: Arc<AtomicU64>,
    queue_pair: Arc<(Mutex<FetchQueueState>, Condvar)>,
    decoded_rx: mpsc::Receiver<FetchOutcome>,
    workers: Vec<JoinHandle<()>>,
    active_card_urls: HashSet<String>,
    active_art_urls: HashSet<String>,
    active_sprite_urls: HashSet<String>,
    failed_urls: HashSet<String>,
    pub loaded_count: u64,
}

impl TextureCache {
    pub fn new(device: &wgpu::Device) -> Self {
        let card_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("card texture array layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2Array,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let mat_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("playmat texture layout"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let card_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("card linear anisotropic sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            anisotropy_clamp: 16,
            ..Default::default()
        });

        let (card_array, card_array_view, card_bind_group) =
            create_card_array(device, &card_layout, &card_sampler, INITIAL_CARD_LAYERS);

        let scope_epoch = Arc::new(AtomicU64::new(1));
        let queue_pair = Arc::new((Mutex::new(FetchQueueState::new()), Condvar::new()));
        let (decoded_tx, decoded_rx) = mpsc::channel();
        let mut workers = Vec::with_capacity(WORKER_COUNT);
        for i in 0..WORKER_COUNT {
            let pair = Arc::clone(&queue_pair);
            let epoch = Arc::clone(&scope_epoch);
            let tx = decoded_tx.clone();
            let handle = thread::Builder::new()
                .name(format!("tex-fetch-{i}"))
                .spawn(move || worker_loop(pair, epoch, tx))
                .expect("spawn texture fetcher thread");
            workers.push(handle);
        }

        let sprites = SpriteCache::new(device, mat_layout.clone());
        Self {
            pool: TexturePoolIndex::new(INITIAL_CARD_LAYERS, MAX_CARD_LAYERS),
            card_array,
            card_array_view,
            card_sampler,
            card_layout,
            card_bind_group,
            zero_card_buf: vec![0u8; (CARD_TEX_W * CARD_TEX_H * 4) as usize],
            mat_layout,
            mat_textures: HashMap::new(),
            portrait_textures: HashMap::new(),
            art_textures: HashMap::new(),
            sprites,
            newly_ready_sprite_urls: Vec::new(),
            newly_failed_sprite_urls: Vec::new(),
            origin: String::new(),
            scope_epoch,
            queue_pair,
            decoded_rx,
            workers,
            active_card_urls: HashSet::new(),
            active_art_urls: HashSet::new(),
            active_sprite_urls: HashSet::new(),
            failed_urls: HashSet::new(),
            loaded_count: 0,
        }
    }

    pub fn set_origin_and_reset_scope(&mut self, queue: &wgpu::Queue, origin: String) {
        self.clear_scope(queue);
        self.origin = origin;
    }

    pub fn clear_scope(&mut self, queue: &wgpu::Queue) {
        self.scope_epoch.fetch_add(1, AtomicOrdering::AcqRel);
        if let Ok(mut q) = self.queue_pair.0.lock() {
            q.clear_all();
        }
        self.queue_pair.1.notify_all();
        let freed = self.pool.clear_all();
        for layer in freed {
            self.zero_layer(queue, layer);
        }
        self.mat_textures.clear();
        self.portrait_textures.clear();
        self.art_textures.clear();
        self.sprites.clear();
        self.newly_ready_sprite_urls.clear();
        self.newly_failed_sprite_urls.clear();
        self.active_card_urls.clear();
        self.active_art_urls.clear();
        self.active_sprite_urls.clear();
        self.failed_urls.clear();
        // Drop any stale decoded frames waiting in the channel.
        while self.decoded_rx.try_recv().is_ok() {}
    }

    pub fn sync_active_urls_with_extras(
        &mut self,
        queue: &wgpu::Queue,
        active_card_urls: &HashSet<String>,
        active_art_urls: &HashSet<String>,
        active_sprite_urls: &HashSet<String>,
        requests: &[(String, TexturePriority, TextureKind)],
        frame_index: u64,
    ) {
        self.active_card_urls = active_card_urls.clone();
        self.active_art_urls = active_art_urls.clone();
        self.active_sprite_urls = active_sprite_urls.clone();
        let freed = self.pool.revoke_absent_card_faces(active_card_urls);
        for layer in freed {
            self.zero_layer(queue, layer);
        }
        self.art_textures.retain(|k, _| active_art_urls.contains(k));

        // Retry failed URLs only if evicted by scope change; prune stale failures.
        self.failed_urls.retain(|u| {
            active_card_urls.contains(u)
                || active_art_urls.contains(u)
                || active_sprite_urls.contains(u)
                || requests.iter().any(|(r, _, _)| r == u)
        });

        let epoch = self.scope_epoch.load(AtomicOrdering::Acquire);
        let mut pushed = false;
        if let Ok(mut q) = self.queue_pair.0.lock() {
            q.revoke_absent_scoped(active_card_urls, active_art_urls, active_sprite_urls);
            if !self.origin.is_empty() {
                for (url, priority, kind) in requests {
                    if url.is_empty() || url == "/img/none" || self.failed_urls.contains(url) {
                        continue;
                    }
                    let already_loaded = match kind {
                        TextureKind::Playmat => {
                            if let Some(mat) = self.mat_textures.get_mut(url) {
                                mat.last_used_frame = frame_index;
                                true
                            } else {
                                false
                            }
                        }
                        TextureKind::Portrait => {
                            if let Some(p) = self.portrait_textures.get_mut(url) {
                                p.last_used_frame = frame_index;
                                true
                            } else {
                                false
                            }
                        }
                        TextureKind::Art => {
                            if let Some(a) = self.art_textures.get_mut(url) {
                                a.last_used_frame = frame_index;
                                true
                            } else {
                                false
                            }
                        }
                        TextureKind::Sprite => self.sprites.contains(url),
                        TextureKind::CardFace | TextureKind::SharedBack => {
                            self.pool.touch(url, frame_index).is_some()
                        }
                    };
                    if !already_loaded && q.enqueue(epoch, &self.origin, url.clone(), *priority, *kind)
                    {
                        pushed = true;
                    }
                }
            }
        }
        if pushed {
            self.queue_pair.1.notify_all();
        }
    }

    pub fn portrait_bind_group(&self, url: &str) -> Option<&wgpu::BindGroup> {
        self.portrait_textures.get(url).map(|m| &m.bind_group)
    }

    pub fn art_bind_group(&self, url: &str) -> Option<&wgpu::BindGroup> {
        self.art_textures.get(url).map(|m| &m.bind_group)
    }

    pub fn take_ready_sprite_urls(&mut self) -> Vec<String> {
        std::mem::take(&mut self.newly_ready_sprite_urls)
    }

    pub fn take_failed_sprite_urls(&mut self) -> Vec<String> {
        std::mem::take(&mut self.newly_failed_sprite_urls)
    }

    pub fn card_layer(&mut self, url: &str, frame_index: u64) -> i32 {
        self.pool
            .touch(url, frame_index)
            .map_or(-1, |layer| layer as i32)
    }

    pub fn mat_bind_group(&self, url: &str) -> Option<&wgpu::BindGroup> {
        self.mat_textures.get(url).map(|m| &m.bind_group)
    }

    pub fn mat_bind_group_and_size(&self, url: &str) -> Option<(&wgpu::BindGroup, u32, u32)> {
        self.mat_textures
            .get(url)
            .map(|m| (&m.bind_group, m.width, m.height))
    }

    pub fn linear_aniso_sampler(&self) -> &wgpu::Sampler {
        &self.card_sampler
    }

    pub fn drain_uploads(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, frame_index: u64) {
        let current_epoch = self.scope_epoch.load(AtomicOrdering::Acquire);
        let mut uploaded = 0usize;
        while uploaded < MAX_UPLOADS_PER_FRAME {
            let Ok(outcome) = self.decoded_rx.try_recv() else {
                break;
            };
            match outcome {
                FetchOutcome::Failed {
                    scope_epoch,
                    url,
                    kind,
                } => {
                    if scope_epoch != current_epoch {
                        continue;
                    }
                    if let Ok(mut q) = self.queue_pair.0.lock() {
                        q.pending_urls.remove(&(kind, url.clone()));
                    }
                    if kind == TextureKind::Sprite {
                        self.newly_failed_sprite_urls.push(url.clone());
                    }
                    self.failed_urls.insert(url);
                }
                FetchOutcome::DecodedSprite {
                    scope_epoch,
                    url,
                    sprite,
                } => {
                    if scope_epoch != current_epoch {
                        continue;
                    }
                    if let Ok(mut q) = self.queue_pair.0.lock() {
                        q.pending_urls.remove(&(TextureKind::Sprite, url.clone()));
                    }
                    if !self.active_sprite_urls.contains(&url) {
                        continue;
                    }
                    self.sprites.insert(device, queue, url.clone(), sprite, frame_index);
                    self.newly_ready_sprite_urls.push(url);
                    self.loaded_count += 1;
                    uploaded += 1;
                }
                FetchOutcome::Decoded {
                    scope_epoch,
                    url,
                    kind,
                    mips,
                } => {
                    if scope_epoch != current_epoch {
                        continue;
                    }
                    if let Ok(mut q) = self.queue_pair.0.lock() {
                        q.pending_urls.remove(&(kind, url.clone()));
                    }
                    if kind == TextureKind::CardFace && !self.active_card_urls.contains(&url) {
                        continue;
                    }
                    if kind == TextureKind::Art && !self.active_art_urls.contains(&url) {
                        continue;
                    }
                    let Some((width, height, _rgba)) = mips.first() else {
                        continue;
                    };
                    let (width, height) = (*width, *height);
                    match kind {
                        TextureKind::CardFace | TextureKind::SharedBack => {
                            if width != CARD_TEX_W || height != CARD_TEX_H || self.pool.contains(&url)
                            {
                                continue;
                            }
                            let (layer, grow_to) =
                                self.pool.allocate(url, kind, scope_epoch, frame_index);
                            if let Some(new_cap) = grow_to {
                                self.grow_card_array(device, queue, new_cap);
                            }
                            for (mip_idx, (mw, mh, data)) in mips.iter().enumerate() {
                                if mip_idx as u32 >= CARD_MIP_LEVELS {
                                    break;
                                }
                                queue.write_texture(
                                    wgpu::TexelCopyTextureInfo {
                                        texture: &self.card_array,
                                        mip_level: mip_idx as u32,
                                        origin: wgpu::Origin3d {
                                            x: 0,
                                            y: 0,
                                            z: layer,
                                        },
                                        aspect: wgpu::TextureAspect::All,
                                    },
                                    data,
                                    wgpu::TexelCopyBufferLayout {
                                        offset: 0,
                                        bytes_per_row: Some(mw * 4),
                                        rows_per_image: Some(*mh),
                                    },
                                    wgpu::Extent3d {
                                        width: *mw,
                                        height: *mh,
                                        depth_or_array_layers: 1,
                                    },
                                );
                            }
                            self.loaded_count += 1;
                            uploaded += 1;
                        }
                        TextureKind::Playmat | TextureKind::Portrait | TextureKind::Art => {
                            let (map, cap, label) = match kind {
                                TextureKind::Playmat => (&mut self.mat_textures, MAX_MAT_TEXTURES, "playmat texture"),
                                TextureKind::Portrait => (&mut self.portrait_textures, MAX_PORTRAIT_TEXTURES, "portrait texture"),
                                TextureKind::Art => (&mut self.art_textures, MAX_ART_TEXTURES, "hologram art texture"),
                                _ => unreachable!(),
                            };
                            if map.contains_key(&url) {
                                continue;
                            }
                            if map.len() >= cap
                                && let Some(victim) = map
                                    .iter()
                                    .min_by_key(|(_, m)| m.last_used_frame)
                                    .map(|(k, _)| k.clone())
                            {
                                map.remove(&victim);
                            }
                            let tex = device.create_texture(&wgpu::TextureDescriptor {
                                label: Some(label),
                                size: wgpu::Extent3d {
                                    width,
                                    height,
                                    depth_or_array_layers: 1,
                                },
                                mip_level_count: mips.len() as u32,
                                sample_count: 1,
                                dimension: wgpu::TextureDimension::D2,
                                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                                usage: wgpu::TextureUsages::TEXTURE_BINDING
                                    | wgpu::TextureUsages::COPY_DST,
                                view_formats: &[],
                            });
                            for (mip_idx, (mw, mh, data)) in mips.iter().enumerate() {
                                queue.write_texture(
                                    wgpu::TexelCopyTextureInfo {
                                        texture: &tex,
                                        mip_level: mip_idx as u32,
                                        origin: wgpu::Origin3d::ZERO,
                                        aspect: wgpu::TextureAspect::All,
                                    },
                                    data,
                                    wgpu::TexelCopyBufferLayout {
                                        offset: 0,
                                        bytes_per_row: Some(mw * 4),
                                        rows_per_image: Some(*mh),
                                    },
                                    wgpu::Extent3d {
                                        width: *mw,
                                        height: *mh,
                                        depth_or_array_layers: 1,
                                    },
                                );
                            }
                            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
                            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                                label: Some(label),
                                layout: &self.mat_layout,
                                entries: &[
                                    wgpu::BindGroupEntry {
                                        binding: 0,
                                        resource: wgpu::BindingResource::TextureView(&view),
                                    },
                                    wgpu::BindGroupEntry {
                                        binding: 1,
                                        resource: wgpu::BindingResource::Sampler(&self.card_sampler),
                                    },
                                ],
                            });
                            map.insert(
                                url,
                                MatTexture {
                                    _texture: tex,
                                    bind_group,
                                    width,
                                    height,
                                    last_used_frame: frame_index,
                                },
                            );
                            self.loaded_count += 1;
                            uploaded += 1;
                        }
                        TextureKind::Sprite => {}
                    }
                }
            }
        }
    }

    pub fn active_card_textures(&self) -> usize {
        self.pool.active_card_textures()
    }

    pub fn evicted_count(&self) -> u64 {
        self.pool.evicted_count
    }

    fn zero_layer(&self, queue: &wgpu::Queue, layer: u32) {
        let mut mw = CARD_TEX_W;
        let mut mh = CARD_TEX_H;
        for mip in 0..CARD_MIP_LEVELS {
            let len = (mw * mh * 4) as usize;
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.card_array,
                    mip_level: mip,
                    origin: wgpu::Origin3d {
                        x: 0,
                        y: 0,
                        z: layer,
                    },
                    aspect: wgpu::TextureAspect::All,
                },
                &self.zero_card_buf[..len],
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(mw * 4),
                    rows_per_image: Some(mh),
                },
                wgpu::Extent3d {
                    width: mw,
                    height: mh,
                    depth_or_array_layers: 1,
                },
            );
            mw = (mw / 2).max(1);
            mh = (mh / 2).max(1);
        }
    }

    fn grow_card_array(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, new_layers: u32) {
        let old_layers = self.card_array.depth_or_array_layers();
        if new_layers <= old_layers {
            return;
        }
        let (new_tex, new_view, new_bg) =
            create_card_array(device, &self.card_layout, &self.card_sampler, new_layers);
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("grow card texture array"),
        });
        let mut mw = CARD_TEX_W;
        let mut mh = CARD_TEX_H;
        for mip in 0..CARD_MIP_LEVELS {
            encoder.copy_texture_to_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.card_array,
                    mip_level: mip,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::TexelCopyTextureInfo {
                    texture: &new_tex,
                    mip_level: mip,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::Extent3d {
                    width: mw,
                    height: mh,
                    depth_or_array_layers: old_layers,
                },
            );
            mw = (mw / 2).max(1);
            mh = (mh / 2).max(1);
        }
        queue.submit(std::iter::once(encoder.finish()));
        self.card_array = new_tex;
        self.card_array_view = new_view;
        self.card_bind_group = new_bg;
    }
}

impl Drop for TextureCache {
    fn drop(&mut self) {
        self.scope_epoch.fetch_add(1, AtomicOrdering::AcqRel);
        if let Ok(mut q) = self.queue_pair.0.lock() {
            q.shutdown = true;
            q.clear_all();
        }
        self.queue_pair.1.notify_all();
        for handle in self.workers.drain(..) {
            let _ = handle.join();
        }
    }
}

fn create_card_array(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    layers: u32,
) -> (wgpu::Texture, wgpu::TextureView, wgpu::BindGroup) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("card texture array"),
        size: wgpu::Extent3d {
            width: CARD_TEX_W,
            height: CARD_TEX_H,
            depth_or_array_layers: layers,
        },
        mip_level_count: CARD_MIP_LEVELS,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_DST
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor {
        dimension: Some(wgpu::TextureViewDimension::D2Array),
        ..Default::default()
    });
    let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("card texture array bind group"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&view),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
        ],
    });
    (tex, view, bg)
}

fn resolve_url(origin: &str, raw: &str) -> Option<Url> {
    if raw.starts_with("http://") || raw.starts_with("https://") {
        Url::parse(raw).ok()
    } else {
        Url::parse(origin).ok()?.join(raw).ok()
    }
}

fn worker_loop(
    pair: Arc<(Mutex<FetchQueueState>, Condvar)>,
    scope_epoch: Arc<AtomicU64>,
    tx: mpsc::Sender<FetchOutcome>,
) {
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .into();

    loop {
        let job = {
            let (lock, cv) = &*pair;
            let mut guard = match lock.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            loop {
                if guard.shutdown {
                    return;
                }
                let epoch = scope_epoch.load(AtomicOrdering::Acquire);
                if let Some(job) = guard.pop_ready(epoch) {
                    break job;
                }
                if let Some(wait) = guard.next_delayed_wake() {
                    let wait = wait.max(Duration::from_millis(20)).min(Duration::from_secs(1));
                    guard = cv.wait_timeout(guard, wait).map(|(g, _)| g).unwrap_or_else(|e| e.into_inner().0);
                } else {
                    guard = cv.wait(guard).unwrap_or_else(|e| e.into_inner());
                }
            }
        };

        if scope_epoch.load(AtomicOrdering::Acquire) != job.scope_epoch {
            if let Ok(mut g) = pair.0.lock() {
                g.pending_urls.remove(&(job.kind, job.url));
            }
            continue;
        }

        let Some(full_url) = resolve_url(&job.origin, &job.url) else {
            if let Ok(mut g) = pair.0.lock() {
                g.pending_urls.remove(&(job.kind, job.url));
            }
            continue;
        };

        let mut retry_after = false;
        let mut sprite_decoded: Option<DecodedSprite> = None;
        let result = match agent.get(full_url.as_str()).call() {
            Ok(resp) if resp.status() == 202 => {
                retry_after = job.retries < MAX_RETRIES_202;
                None
            }
            Ok(resp) if resp.status() == 200 => {
                let mut body = Vec::new();
                let read_ok = resp
                    .into_body()
                    .into_reader()
                    .take(MAX_FETCH_BYTES + 1)
                    .read_to_end(&mut body)
                    .is_ok();
                if read_ok && (body.len() as u64) <= MAX_FETCH_BYTES {
                    if job.kind == TextureKind::Sprite {
                        sprite_decoded = decode_sprite_bytes(&body);
                        None
                    } else {
                        decode_and_resize(&body, job.kind)
                    }
                } else {
                    None
                }
            }
            _ => None,
        };

        if retry_after && scope_epoch.load(AtomicOrdering::Acquire) == job.scope_epoch {
            let mut next = job.clone();
            next.retries += 1;
            next.ready_at = Instant::now() + Duration::from_secs(1);
            if let Ok(mut g) = pair.0.lock() {
                if !g.shutdown && g.is_url_still_active(next.kind, &next.url) {
                    g.delayed.push(next);
                } else {
                    g.pending_urls.remove(&(next.kind, next.url));
                }
            }
            continue;
        }

        let still_valid = {
            if let Ok(mut g) = pair.0.lock() {
                let valid = scope_epoch.load(AtomicOrdering::Acquire) == job.scope_epoch
                    && g.is_url_still_active(job.kind, &job.url);
                if !valid {
                    g.pending_urls.remove(&(job.kind, job.url.clone()));
                }
                valid
            } else {
                false
            }
        };

        if still_valid {
            let outcome = if let Some(sprite) = sprite_decoded {
                FetchOutcome::DecodedSprite {
                    scope_epoch: job.scope_epoch,
                    url: job.url,
                    sprite,
                }
            } else if let Some(mips) = result {
                FetchOutcome::Decoded {
                    scope_epoch: job.scope_epoch,
                    url: job.url,
                    kind: job.kind,
                    mips,
                }
            } else {
                FetchOutcome::Failed {
                    scope_epoch: job.scope_epoch,
                    url: job.url,
                    kind: job.kind,
                }
            };
            let _ = tx.send(outcome);
        }
    }
}

fn srgb_u8_to_linear(v: u8) -> f32 {
    let c = v as f32 / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb_u8(c: f32) -> u8 {
    let c = c.clamp(0.0, 1.0);
    let s = if c <= 0.0031308 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8
}

/// Generates a full mip chain via gamma-correct 2x2 box filtering (alpha-preserving).
pub fn generate_mips_rgba(
    width: u32,
    height: u32,
    base_rgba: Vec<u8>,
    levels: u32,
) -> Vec<(u32, u32, Vec<u8>)> {
    let mut out = Vec::with_capacity(levels.max(1) as usize);
    out.push((width, height, base_rgba));
    let mut cur_w = width;
    let mut cur_h = height;
    for _ in 1..levels.max(1) {
        if cur_w == 1 && cur_h == 1 {
            break;
        }
        let next_w = (cur_w / 2).max(1);
        let next_h = (cur_h / 2).max(1);
        let src = &out.last().unwrap().2;
        let mut dst = vec![0u8; (next_w * next_h * 4) as usize];
        for y in 0..next_h {
            let sy0 = (y * 2).min(cur_h - 1);
            let sy1 = (sy0 + 1).min(cur_h - 1);
            for x in 0..next_w {
                let sx0 = (x * 2).min(cur_w - 1);
                let sx1 = (sx0 + 1).min(cur_w - 1);
                let coords = [(sx0, sy0), (sx1, sy0), (sx0, sy1), (sx1, sy1)];
                let (mut r, mut g, mut b, mut a) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
                for (sx, sy) in coords {
                    let i = ((sy * cur_w + sx) * 4) as usize;
                    r += srgb_u8_to_linear(src[i]);
                    g += srgb_u8_to_linear(src[i + 1]);
                    b += srgb_u8_to_linear(src[i + 2]);
                    a += src[i + 3] as f32 / 255.0;
                }
                let o = ((y * next_w + x) * 4) as usize;
                dst[o] = linear_to_srgb_u8(r * 0.25);
                dst[o + 1] = linear_to_srgb_u8(g * 0.25);
                dst[o + 2] = linear_to_srgb_u8(b * 0.25);
                dst[o + 3] = (a * 0.25 * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            }
        }
        out.push((next_w, next_h, dst));
        cur_w = next_w;
        cur_h = next_h;
    }
    out
}

/// Frames a portrait into a 512x512 `#fbf8f0` rounded-rect card matching `figures.ts::maskPicture`.
pub fn frame_portrait_rgba(img: &image::DynamicImage) -> Vec<u8> {
    const SIZE: usize = PORTRAIT_SIZE as usize;
    const INSET: usize = 26;
    const INNER: u32 = 460;
    const HALF: f32 = SIZE as f32 * 0.5;
    const RADIUS: f32 = 50.0;
    const BOX_HALF: f32 = INNER as f32 * 0.5 - RADIUS;
    const BG: [u8; 4] = [251, 248, 240, 255];

    let cropped = img
        .resize_to_fill(INNER, INNER, FilterType::CatmullRom)
        .to_rgba8();
    let mut out = vec![0u8; SIZE * SIZE * 4];
    for px in out.chunks_exact_mut(4) {
        px.copy_from_slice(&BG);
    }

    for py in INSET..(INSET + INNER as usize) {
        for px in INSET..(INSET + INNER as usize) {
            let dx = (px as f32 + 0.5 - HALF).abs() - BOX_HALF;
            let dy = (py as f32 + 0.5 - HALF).abs() - BOX_HALF;
            let sdf = dx.max(0.0).hypot(dy.max(0.0)) + dx.max(dy).min(0.0) - RADIUS;
            let clip = (0.5 - sdf).clamp(0.0, 1.0);
            if clip <= 0.0 {
                continue;
            }
            let src = cropped.get_pixel((px - INSET) as u32, (py - INSET) as u32).0;
            let a = (src[3] as f32 / 255.0) * clip;
            let dst = (py * SIZE + px) * 4;
            for c in 0..3 {
                let bg = BG[c] as f32;
                let fg = src[c] as f32;
                out[dst + c] = (fg * a + bg * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
            }
            out[dst + 3] = 255;
        }
    }
    out
}

fn decode_and_resize(bytes: &[u8], kind: TextureKind) -> Option<Vec<(u32, u32, Vec<u8>)>> {
    let img = image::load_from_memory(bytes).ok()?;
    if kind == TextureKind::Portrait {
        let framed = frame_portrait_rgba(&img);
        return Some(generate_mips_rgba(PORTRAIT_SIZE, PORTRAIT_SIZE, framed, 10));
    }
    let resized = match kind {
        TextureKind::CardFace | TextureKind::SharedBack => {
            img.resize_exact(CARD_TEX_W, CARD_TEX_H, FilterType::CatmullRom)
        }
        TextureKind::Playmat => {
            if img.width() > MAT_MAX_W || img.height() > MAT_MAX_H {
                img.resize(MAT_MAX_W, MAT_MAX_H, FilterType::Triangle)
            } else {
                img
            }
        }
        TextureKind::Art => {
            if img.width() > ART_MAX_SIZE || img.height() > ART_MAX_SIZE {
                img.resize(ART_MAX_SIZE, ART_MAX_SIZE, FilterType::Triangle)
            } else {
                img
            }
        }
        TextureKind::Portrait | TextureKind::Sprite => img,
    };
    let rgba = resized.to_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    let raw = rgba.into_raw();
    if matches!(kind, TextureKind::CardFace | TextureKind::SharedBack) {
        Some(generate_mips_rgba(w, h, raw, CARD_MIP_LEVELS))
    } else if kind == TextureKind::Playmat {
        let levels = (w.max(h).ilog2() + 1).min(10);
        Some(generate_mips_rgba(w, h, raw, levels))
    } else {
        Some(vec![(w, h, raw)])
    }
}

pub fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut buf = 0u32;
    let mut bits = 0u32;
    let mut seen_pad = false;
    for b in input.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            seen_pad = true;
            continue;
        }
        if seen_pad {
            return None;
        }
        let val = match b {
            b'A'..=b'Z' => (b - b'A') as u32,
            b'a'..=b'z' => (b - b'a' + 26) as u32,
            b'0'..=b'9' => (b - b'0' + 52) as u32,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}

pub fn generate_mips_linear_rgba(
    width: u32,
    height: u32,
    base_rgba: Vec<u8>,
) -> Vec<(u32, u32, Vec<u8>)> {
    let levels = (width.max(height).ilog2() + 1) as usize;
    let mut out = Vec::with_capacity(levels);
    out.push((width, height, base_rgba));
    let mut cur_w = width;
    let mut cur_h = height;
    while cur_w > 1 || cur_h > 1 {
        let next_w = (cur_w / 2).max(1);
        let next_h = (cur_h / 2).max(1);
        let src = &out.last().unwrap().2;
        let mut dst = vec![0u8; (next_w * next_h * 4) as usize];
        for y in 0..next_h {
            let sy0 = (y * 2).min(cur_h - 1);
            let sy1 = (sy0 + 1).min(cur_h - 1);
            for x in 0..next_w {
                let sx0 = (x * 2).min(cur_w - 1);
                let sx1 = (sx0 + 1).min(cur_w - 1);
                let coords = [(sx0, sy0), (sx1, sy0), (sx0, sy1), (sx1, sy1)];
                let (mut r, mut g, mut b, mut a) = (0u32, 0u32, 0u32, 0u32);
                for (sx, sy) in coords {
                    let i = ((sy * cur_w + sx) * 4) as usize;
                    r += src[i] as u32;
                    g += src[i + 1] as u32;
                    b += src[i + 2] as u32;
                    a += src[i + 3] as u32;
                }
                let o = ((y * next_w + x) * 4) as usize;
                dst[o] = ((r + 2) / 4) as u8;
                dst[o + 1] = ((g + 2) / 4) as u8;
                dst[o + 2] = ((b + 2) / 4) as u8;
                dst[o + 3] = ((a + 2) / 4) as u8;
            }
        }
        out.push((next_w, next_h, dst));
        cur_w = next_w;
        cur_h = next_h;
    }
    out
}

pub fn decode_png_linear_sheet(png_base64: &str) -> Option<Vec<(u32, u32, Vec<u8>)>> {
    if png_base64.is_empty() {
        return None;
    }
    let bytes = decode_base64(png_base64)?;
    let img = image::load_from_memory(&bytes).ok()?;
    let rgba = img.to_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    if w == 0 || h == 0 {
        return None;
    }
    Some(generate_mips_linear_rgba(w, h, rgba.into_raw()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn priority_queue_orders_hand_before_table_before_pile() {
        let mut q = FetchQueueState::new();
        let active: HashSet<String> = ["/img/pile", "/img/table", "/img/hand"]
            .into_iter()
            .map(String::from)
            .collect();
        q.active_card_urls = active;
        q.enqueue(1, "http://127.0.0.1:3000", "/img/pile".into(), TexturePriority::PileOrBackOrMat, TextureKind::CardFace);
        q.enqueue(1, "http://127.0.0.1:3000", "/img/table".into(), TexturePriority::TableFace, TextureKind::CardFace);
        q.enqueue(1, "http://127.0.0.1:3000", "/img/hand".into(), TexturePriority::HandOrHover, TextureKind::CardFace);

        assert_eq!(q.pop_ready(1).unwrap().url, "/img/hand");
        assert_eq!(q.pop_ready(1).unwrap().url, "/img/table");
        assert_eq!(q.pop_ready(1).unwrap().url, "/img/pile");
        assert!(q.pop_ready(1).is_none());
    }

    #[test]
    fn pool_respects_bounds_and_evicts_lru() {
        let mut pool = TexturePoolIndex::new(2, 4);
        assert_eq!(pool.allocate("a".into(), TextureKind::CardFace, 1, 1), (0, None));
        assert_eq!(pool.allocate("b".into(), TextureKind::CardFace, 1, 2), (1, None));
        assert_eq!(pool.allocate("c".into(), TextureKind::CardFace, 1, 3), (2, Some(4)));
        assert_eq!(pool.allocate("d".into(), TextureKind::CardFace, 1, 4), (3, None));
        pool.touch("a", 10);
        // Pool is full; "b" is least recently used and gets replaced.
        let (layer, grow) = pool.allocate("e".into(), TextureKind::CardFace, 1, 11);
        assert_eq!(layer, 1);
        assert_eq!(grow, None);
        assert!(!pool.contains("b"));
        assert!(pool.contains("a"));
        assert!(pool.contains("e"));
        assert_eq!(pool.evicted_count, 1);
    }

    #[test]
    fn revocation_and_clear_scope_drop_private_card_faces_only() {
        let mut pool = TexturePoolIndex::new(4, 4);
        pool.allocate("/img/back".into(), TextureKind::SharedBack, 1, 1);
        pool.allocate("/img/a".into(), TextureKind::CardFace, 1, 2);
        pool.allocate("/img/b".into(), TextureKind::CardFace, 1, 3);
        assert_eq!(pool.active_card_textures(), 2);

        let keep: HashSet<String> = ["/img/a".to_owned()].into_iter().collect();
        let freed = pool.revoke_absent_card_faces(&keep);
        assert_eq!(freed, vec![2]);
        assert!(pool.contains("/img/back"));
        assert!(pool.contains("/img/a"));
        assert!(!pool.contains("/img/b"));
        assert_eq!(pool.active_card_textures(), 1);
        assert_eq!(pool.evicted_count, 1);

        let cleared = pool.clear_card_faces();
        assert_eq!(cleared, vec![1]);
        assert!(pool.contains("/img/back"));
        assert_eq!(pool.active_card_textures(), 0);
        assert_eq!(pool.evicted_count, 2);

        let mut q = FetchQueueState::new();
        q.active_card_urls = keep;
        q.enqueue(1, "http://127.0.0.1:3000", "/img/a".into(), TexturePriority::HandOrHover, TextureKind::CardFace);
        q.enqueue(1, "http://127.0.0.1:3000", "/img/secret".into(), TexturePriority::HandOrHover, TextureKind::CardFace);
        // Stale epoch drops everything.
        assert!(q.pop_ready(2).is_none());
        assert!(q.pending_urls.is_empty());
    }

    #[test]
    fn in_flight_shared_back_survives_revoke_absent() {
        let mut q = FetchQueueState::new();
        assert!(q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/back".into(),
            TexturePriority::PileOrBackOrMat,
            TextureKind::SharedBack,
        ));
        assert!(q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/face".into(),
            TexturePriority::TableFace,
            TextureKind::CardFace,
        ));
        // Simulate a worker popping the SharedBack job from the heap while still in flight.
        let popped = q.pop_ready(1).unwrap();
        assert_eq!(popped.url, "/img/back");
        // No active CardFace URLs remain.
        q.revoke_absent(&HashSet::new());
        // SharedBack remains marked pending so subsequent frames don't re-enqueue it.
        assert!(!q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/back".into(),
            TexturePriority::PileOrBackOrMat,
            TextureKind::SharedBack,
        ));
        // Absent CardFace was evicted from pending_urls.
        assert!(!q.pending_urls.contains(&(TextureKind::CardFace, "/img/face".to_owned())));
        assert!(q.pending_urls.contains(&(TextureKind::SharedBack, "/img/back".to_owned())));
    }

    #[test]
    fn pending_urls_keyed_by_kind_and_url() {
        let mut q = FetchQueueState::new();
        assert!(q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/card".into(),
            TexturePriority::TableFace,
            TextureKind::CardFace,
        ));
        assert!(q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/card".into(),
            TexturePriority::TableFace,
            TextureKind::Art,
        ));
        assert!(!q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/card".into(),
            TexturePriority::TableFace,
            TextureKind::Art,
        ));
        assert!(!q.enqueue(
            1,
            "http://127.0.0.1:3000",
            "/img/card".into(),
            TexturePriority::HandOrHover,
            TextureKind::CardFace,
        ));
    }

    #[test]
    fn generate_mips_rgba_builds_full_card_chain_and_preserves_alpha() {
        let mut base = vec![0u8; (CARD_TEX_W * CARD_TEX_H * 4) as usize];
        for px in base.chunks_exact_mut(4) {
            px[0] = 200;
            px[1] = 100;
            px[2] = 50;
            px[3] = 128;
        }
        let mips = generate_mips_rgba(CARD_TEX_W, CARD_TEX_H, base, CARD_MIP_LEVELS);
        assert_eq!(mips.len(), CARD_MIP_LEVELS as usize);
        assert_eq!((mips[0].0, mips[0].1), (512, 716));
        assert_eq!((mips[1].0, mips[1].1), (256, 358));
        assert_eq!((mips[7].0, mips[7].1), (4, 5));
        for &(w, h, ref data) in &mips {
            assert_eq!(data.len(), (w * h * 4) as usize);
            assert!((data[0] as i32 - 200).abs() <= 2);
            assert!((data[3] as i32 - 128).abs() <= 2);
        }
    }

    #[test]
    fn decode_base64_linear_mips_and_png_sheet() {
        assert_eq!(decode_base64("SGVsbG8=").as_deref(), Some(b"Hello".as_slice()));
        assert_eq!(decode_base64("YQ==\n").as_deref(), Some(b"a".as_slice()));
        assert!(decode_base64("!!!").is_none());

        // 4x2 linear box filter preserves exact arithmetic mean (no sRGB gamma).
        let base = vec![
            0, 0, 0, 255, 200, 100, 0, 255, 40, 80, 0, 255, 160, 200, 0, 255,
            0, 0, 0, 255, 200, 100, 0, 255, 40, 80, 0, 255, 160, 200, 0, 255,
        ];
        let mips = generate_mips_linear_rgba(4, 2, base);
        assert_eq!(mips.len(), 3);
        assert_eq!((mips[0].0, mips[0].1), (4, 2));
        assert_eq!((mips[1].0, mips[1].1), (2, 1));
        assert_eq!(&mips[1].2[0..4], &[100, 50, 0, 255]);
        assert_eq!(&mips[1].2[4..8], &[100, 140, 0, 255]);
        assert_eq!((mips[2].0, mips[2].1), (1, 1));
        assert_eq!(&mips[2].2[0..4], &[100, 95, 0, 255]);

        // Round-trip a tiny 2x2 PNG encoded with the image crate.
        let mut buf = Vec::new();
        let img = image::RgbaImage::from_raw(2, 2, vec![120, 200, 0, 255, 120, 200, 0, 255, 120, 200, 0, 255, 120, 200, 0, 255]).unwrap();
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut std::io::Cursor::new(&mut buf), image::ImageFormat::Png)
            .unwrap();
        let b64 = encode_base64_for_test(&buf);
        let decoded = decode_png_linear_sheet(&b64).expect("decode png sheet");
        assert_eq!(decoded.len(), 2);
        assert_eq!(&decoded[0].2[0..4], &[120, 200, 0, 255]);
        assert_eq!(&decoded[1].2[0..4], &[120, 200, 0, 255]);
    }

    #[test]
    fn frame_portrait_adds_cream_border_and_keeps_top_up() {
        let mut src = image::RgbaImage::new(120, 60);
        for y in 0..60 {
            let px = if y < 30 {
                image::Rgba([20, 80, 220, 255])
            } else {
                image::Rgba([30, 190, 60, 255])
            };
            for x in 0..120 {
                src.put_pixel(x, y, px);
            }
        }
        let framed = frame_portrait_rgba(&image::DynamicImage::ImageRgba8(src));
        assert_eq!(framed.len(), (PORTRAIT_SIZE * PORTRAIT_SIZE * 4) as usize);
        let at = |x: usize, y: usize| -> [u8; 4] {
            let i = (y * PORTRAIT_SIZE as usize + x) * 4;
            [framed[i], framed[i + 1], framed[i + 2], framed[i + 3]]
        };
        let cream = [251, 248, 240, 255];
        assert_eq!(at(0, 0), cream);
        assert_eq!(at(10, 256), cream);
        assert_eq!(at(30, 30), cream);
        let top = at(256, 60);
        let bottom = at(256, 450);
        assert!(top[2] > top[1] && top[2] > top[0], "expected blue top, got {top:?}");
        assert!(bottom[1] > bottom[2] && bottom[1] > bottom[0], "expected green bottom, got {bottom:?}");
    }

    fn encode_base64_for_test(input: &[u8]) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for chunk in input.chunks(3) {
            let b0 = chunk[0] as u32;
            let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
            let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
            let n = (b0 << 16) | (b1 << 8) | b2;
            out.push(TABLE[((n >> 18) & 63) as usize] as char);
            out.push(TABLE[((n >> 12) & 63) as usize] as char);
            out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
            out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
        }
        out
    }
}
