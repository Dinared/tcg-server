use std::time::Instant;

use serde_json::{Value, json};

pub struct Metrics {
    pub start_instant: Instant,
    pub sidecar_ready_ms: Option<f64>,
    pub cef_init_ms: Option<f64>,
    pub first_paint_ms: Option<f64>,
    pub frame_times_ms: Vec<f64>,
    pub render_pass_ms: Vec<f64>,
    pub osr_upload_ms: Vec<f64>,
    pub cef_paint_count: u64,
    pub osr_mode: String,
    pub gpu_import_error: Option<String>,
    pub ipc_messages_received: u64,
    pub textures_loaded: u64,
    pub textures_evicted: u64,
    pub active_card_textures: usize,
    pub hand_cards_rendered: usize,
    pub marks_rendered: usize,
    pub dice_rendered: usize,
    pub auras_rendered: usize,
    pub props_rendered: usize,
    pub particles_active: usize,
    pub figures_rendered: usize,
    pub holograms_rendered: usize,
    pub sprites_rendered: usize,
    pub background_tables_rendered: usize,
    pub quality: String,
    pub aa_mode: String,
    pub rt_supported: bool,
    pub rt_active: bool,
    pub eval_js_done: bool,
}

impl Metrics {
    pub fn new(start_instant: Instant, initial_osr_mode: &str) -> Self {
        Self {
            start_instant,
            sidecar_ready_ms: None,
            cef_init_ms: None,
            first_paint_ms: None,
            frame_times_ms: Vec::with_capacity(1024),
            render_pass_ms: Vec::with_capacity(1024),
            osr_upload_ms: Vec::with_capacity(1024),
            cef_paint_count: 0,
            osr_mode: initial_osr_mode.to_owned(),
            gpu_import_error: None,
            ipc_messages_received: 0,
            textures_loaded: 0,
            textures_evicted: 0,
            active_card_textures: 0,
            hand_cards_rendered: 0,
            marks_rendered: 0,
            dice_rendered: 0,
            auras_rendered: 0,
            props_rendered: 0,
            particles_active: 0,
            figures_rendered: 0,
            holograms_rendered: 0,
            sprites_rendered: 0,
            background_tables_rendered: 0,
            quality: "high".to_owned(),
            aa_mode: "none".to_owned(),
            rt_supported: false,
            rt_active: false,
            eval_js_done: false,
        }
    }

    pub fn record_first_paint(&mut self) {
        if self.first_paint_ms.is_none() {
            self.first_paint_ms = Some(self.start_instant.elapsed().as_secs_f64() * 1000.0);
        }
    }

    pub fn push_osr_upload(&mut self, upload_ms: f64) {
        if upload_ms.is_finite() && upload_ms >= 0.0 {
            self.osr_upload_ms.push(upload_ms);
        }
    }

    pub fn summary_json(
        &self,
        width: u32,
        height: u32,
        card_count: usize,
        seat_count: usize,
        adapter_info: &str,
        supports_dmabuf: bool,
        present_mode: &str,
    ) -> Value {
        let mut frames = self.frame_times_ms.clone();
        frames.sort_by(f64::total_cmp);
        let mut render = self.render_pass_ms.clone();
        render.sort_by(f64::total_cmp);
        let mut uploads = self.osr_upload_ms.clone();
        uploads.sort_by(f64::total_cmp);

        let mean_ms = mean(&frames);
        let mean_fps = if mean_ms > 0.0 { 1000.0 / mean_ms } else { 0.0 };
        let mut summary = json!({
            "width": width,
            "height": height,
            "card_count": card_count,
            "seat_count": seat_count,
            "adapter": adapter_info,
            "supports_dmabuf": supports_dmabuf,
            "present_mode": present_mode,
            "osr_mode": self.osr_mode,
            "gpu_import_error": self.gpu_import_error,
            "sidecar_ready_ms": self.sidecar_ready_ms.map(round2),
            "cef_init_ms": self.cef_init_ms.map(round2),
            "first_paint_ms": self.first_paint_ms.map(round2),
            "frames": frames.len(),
            "p50_ms": round2(percentile(&frames, 50.0)),
            "p95_ms": round2(percentile(&frames, 95.0)),
            "p99_ms": round2(percentile(&frames, 99.0)),
            "mean_ms": round2(mean_ms),
            "mean_fps": round2(mean_fps),
            "render_pass_p50_ms": round2(percentile(&render, 50.0)),
            "render_pass_p95_ms": round2(percentile(&render, 95.0)),
            "osr_upload_count": uploads.len(),
            "osr_upload_p50_ms": round2(percentile(&uploads, 50.0)),
            "osr_upload_p95_ms": round2(percentile(&uploads, 95.0)),
            "cef_paint_count": self.cef_paint_count,
            "ipc_messages_received": self.ipc_messages_received,
            "textures_loaded": self.textures_loaded,
            "textures_evicted": self.textures_evicted,
            "active_card_textures": self.active_card_textures,
            "hand_cards_rendered": self.hand_cards_rendered,
            "marks_rendered": self.marks_rendered,
            "dice_rendered": self.dice_rendered,
            "auras_rendered": self.auras_rendered,
            "props_rendered": self.props_rendered,
            "particles_active": self.particles_active,
            "figures_rendered": self.figures_rendered,
            "holograms_rendered": self.holograms_rendered,
            "sprites_rendered": self.sprites_rendered,
            "background_tables_rendered": self.background_tables_rendered,
            "quality": self.quality,
            "aa_mode": self.aa_mode,
            "rss_mb": current_rss_mb().map(round2),
        });
        if let Some(obj) = summary.as_object_mut() {
            obj.insert("rt_supported".to_owned(), json!(self.rt_supported));
            obj.insert("rt_active".to_owned(), json!(self.rt_active));
        }
        summary
    }
}

pub fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let clamped = p.clamp(0.0, 100.0);
    let idx = ((clamped / 100.0) * (sorted.len() - 1) as f64).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn mean(values: &[f64]) -> f64 {
    if values.is_empty() {
        0.0
    } else {
        values.iter().sum::<f64>() / values.len() as f64
    }
}

fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}

pub fn current_rss_mb() -> Option<f64> {
    #[cfg(target_os = "linux")]
    {
        let status = std::fs::read_to_string("/proc/self/status").ok()?;
        for line in status.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                let kb: f64 = rest.split_whitespace().next()?.parse().ok()?;
                return Some(kb / 1024.0);
            }
        }
        None
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_percentiles() {
        assert_eq!(percentile(&[], 50.0), 0.0);
        let data = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0];
        assert_eq!(percentile(&data, 0.0), 1.0);
        assert_eq!(percentile(&data, 50.0), 6.0);
        assert_eq!(percentile(&data, 100.0), 10.0);
    }

    #[test]
    fn builds_summary_json() {
        let mut metrics = Metrics::new(Instant::now(), "gpu_dmabuf");
        metrics.sidecar_ready_ms = Some(123.456);
        metrics.cef_init_ms = Some(210.0);
        metrics.first_paint_ms = Some(300.5);
        metrics.cef_paint_count = 5;
        metrics.ipc_messages_received = 4;
        metrics.frame_times_ms.extend([16.6, 16.7]);
        metrics.render_pass_ms.extend([0.4, 0.5]);
        metrics.push_osr_upload(0.25);

        metrics.aa_mode = "msaa4x".to_owned();
        let summary = metrics.summary_json(1920, 1080, 300, 6, "Test GPU", true, "Immediate");
        assert_eq!(summary["present_mode"], "Immediate");
        assert_eq!(summary["aa_mode"], "msaa4x");
        assert_eq!(summary["width"], 1920);
        assert_eq!(summary["height"], 1080);
        assert_eq!(summary["card_count"], 300);
        assert_eq!(summary["seat_count"], 6);
        assert_eq!(summary["osr_mode"], "gpu_dmabuf");
        assert_eq!(summary["frames"], 2);
        assert_eq!(summary["ipc_messages_received"], 4);
        assert!(summary["mean_fps"].as_f64().unwrap() > 59.0);
    }
}
