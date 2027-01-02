use std::time::{Duration, Instant};

use cef::ImplBrowserHost;
use cef::sys::cef_event_flags_t;
use winit::dpi::PhysicalPosition;
use winit::event::{ElementState, Ime, KeyEvent as WinitKeyEvent, MouseButton, MouseScrollDelta};
use winit::keyboard::{Key, KeyCode, ModifiersState, PhysicalKey};

const MULTI_CLICK_WINDOW: Duration = Duration::from_millis(500);
const MULTI_CLICK_DIST: i32 = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClipboardShortcut {
    Copy,
    Cut,
    Paste,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyIntercept {
    Forward,
    Swallow,
    Clipboard(ClipboardShortcut),
}

#[inline]
const fn flag_bits(flag: cef_event_flags_t) -> u32 {
    flag.0 as u32
}

pub struct InputState {
    pub cursor_logical: (i32, i32),
    pub scale_factor: f64,
    modifiers: u32,
    mouse_buttons: u32,
    last_click: Option<(Instant, MouseButton, (i32, i32), i32)>,
    swallowed_keys: Vec<KeyCode>,
}

impl InputState {
    pub fn new(scale_factor: f64) -> Self {
        Self {
            cursor_logical: (0, 0),
            scale_factor: scale_factor.max(0.5),
            modifiers: 0,
            mouse_buttons: 0,
            last_click: None,
            swallowed_keys: Vec::new(),
        }
    }

    pub fn intercept_key_event(&mut self, event: &WinitKeyEvent) -> KeyIntercept {
        self.intercept_key_parts(
            event.state,
            event.repeat,
            event.physical_key,
            &event.logical_key,
        )
    }

    fn intercept_key_parts(
        &mut self,
        state: ElementState,
        repeat: bool,
        physical_key: PhysicalKey,
        logical_key: &Key,
    ) -> KeyIntercept {
        match state {
            ElementState::Pressed => {
                if let Some(shortcut) =
                    detect_clipboard_shortcut_parts(self.modifiers, physical_key, logical_key)
                {
                    if let PhysicalKey::Code(code) = physical_key
                        && !self.swallowed_keys.contains(&code)
                    {
                        self.swallowed_keys.push(code);
                    }
                    if repeat {
                        KeyIntercept::Swallow
                    } else {
                        KeyIntercept::Clipboard(shortcut)
                    }
                } else {
                    KeyIntercept::Forward
                }
            }
            ElementState::Released => {
                if let PhysicalKey::Code(code) = physical_key
                    && let Some(idx) = self.swallowed_keys.iter().position(|&c| c == code)
                {
                    self.swallowed_keys.swap_remove(idx);
                    KeyIntercept::Swallow
                } else {
                    KeyIntercept::Forward
                }
            }
        }
    }

    pub fn set_modifiers(&mut self, mods: ModifiersState) {
        self.modifiers = winit_mods_to_cef(mods);
    }

    fn event_modifiers(&self) -> u32 {
        self.modifiers | self.mouse_buttons
    }

    pub fn physical_to_logical(&self, pos: PhysicalPosition<f64>) -> (i32, i32) {
        (
            (pos.x / self.scale_factor).round() as i32,
            (pos.y / self.scale_factor).round() as i32,
        )
    }

    pub fn next_click_count(&mut self, button: MouseButton, pos: (i32, i32), now: Instant) -> i32 {
        let count = match self.last_click {
            Some((prev_time, prev_btn, prev_pos, prev_count))
                if prev_btn == button
                    && now.duration_since(prev_time) <= MULTI_CLICK_WINDOW
                    && (pos.0 - prev_pos.0).abs() <= MULTI_CLICK_DIST
                    && (pos.1 - prev_pos.1).abs() <= MULTI_CLICK_DIST =>
            {
                (prev_count % 3) + 1
            }
            _ => 1,
        };
        self.last_click = Some((now, button, pos, count));
        count
    }

    pub fn forward_cursor_moved(&mut self, host: &cef::BrowserHost, pos: PhysicalPosition<f64>) {
        self.cursor_logical = self.physical_to_logical(pos);
        let event = cef::MouseEvent {
            x: self.cursor_logical.0,
            y: self.cursor_logical.1,
            modifiers: self.event_modifiers(),
        };
        host.send_mouse_move_event(Some(&event), 0);
    }

    pub fn forward_cursor_left(&self, host: &cef::BrowserHost) {
        let event = cef::MouseEvent {
            x: self.cursor_logical.0,
            y: self.cursor_logical.1,
            modifiers: self.event_modifiers(),
        };
        host.send_mouse_move_event(Some(&event), 1);
    }

    pub fn forward_mouse_input(
        &mut self,
        host: &cef::BrowserHost,
        state: ElementState,
        button: MouseButton,
    ) {
        let Some((cef_button, flag)) = map_mouse_button(button) else {
            return;
        };
        let mouse_up = state == ElementState::Released;
        if mouse_up {
            self.mouse_buttons &= !flag;
        } else {
            self.mouse_buttons |= flag;
            host.set_focus(1);
        }
        let click_count = if mouse_up {
            self.last_click.map_or(1, |(_, _, _, c)| c)
        } else {
            self.next_click_count(button, self.cursor_logical, Instant::now())
        };
        let event = cef::MouseEvent {
            x: self.cursor_logical.0,
            y: self.cursor_logical.1,
            modifiers: self.event_modifiers(),
        };
        host.send_mouse_click_event(Some(&event), cef_button, i32::from(mouse_up), click_count);
    }

    pub fn forward_mouse_wheel(&self, host: &cef::BrowserHost, delta: MouseScrollDelta) {
        let (dx, dy) = match delta {
            MouseScrollDelta::LineDelta(x, y) => ((x * 120.0).round() as i32, (y * 120.0).round() as i32),
            MouseScrollDelta::PixelDelta(pos) => (
                (pos.x / self.scale_factor).round() as i32,
                (pos.y / self.scale_factor).round() as i32,
            ),
        };
        let event = cef::MouseEvent {
            x: self.cursor_logical.0,
            y: self.cursor_logical.1,
            modifiers: self.event_modifiers(),
        };
        host.send_mouse_wheel_event(Some(&event), dx, dy);
    }

    pub fn forward_key_event(&self, host: &cef::BrowserHost, event: &WinitKeyEvent) {
        let windows_key_code = match event.physical_key {
            PhysicalKey::Code(code) => map_key_code(code),
            PhysicalKey::Unidentified(_) => 0,
        };
        let mut modifiers = self.event_modifiers();
        if event.repeat {
            modifiers |= flag_bits(cef_event_flags_t::EVENTFLAG_IS_REPEAT);
        }

        if event.state == ElementState::Pressed {
            let down = cef::KeyEvent {
                type_: cef::KeyEventType::RAWKEYDOWN,
                modifiers,
                windows_key_code,
                native_key_code: 0,
                is_system_key: 0,
                character: 0,
                unmodified_character: 0,
                focus_on_editable_field: 0,
                ..Default::default()
            };
            host.send_key_event(Some(&down));

            if let Some(text) = &event.text {
                let ctrl_or_alt = (self.modifiers
                    & (flag_bits(cef_event_flags_t::EVENTFLAG_CONTROL_DOWN)
                        | flag_bits(cef_event_flags_t::EVENTFLAG_ALT_DOWN)
                        | flag_bits(cef_event_flags_t::EVENTFLAG_COMMAND_DOWN)))
                    != 0;
                if !ctrl_or_alt {
                    for ch in text.encode_utf16() {
                        if ch >= 0x20 || ch == b'\r' as u16 || ch == b'\t' as u16 {
                            let char_ev = cef::KeyEvent {
                                type_: cef::KeyEventType::CHAR,
                                modifiers,
                                windows_key_code: ch as i32,
                                native_key_code: 0,
                                is_system_key: 0,
                                character: ch,
                                unmodified_character: ch,
                                focus_on_editable_field: 0,
                                ..Default::default()
                            };
                            host.send_key_event(Some(&char_ev));
                        }
                    }
                }
            }
        } else {
            let up = cef::KeyEvent {
                type_: cef::KeyEventType::KEYUP,
                modifiers,
                windows_key_code,
                native_key_code: 0,
                is_system_key: 0,
                character: 0,
                unmodified_character: 0,
                focus_on_editable_field: 0,
                ..Default::default()
            };
            host.send_key_event(Some(&up));
        }
    }

    pub fn forward_ime(&self, host: &cef::BrowserHost, ime: Ime) {
        match ime {
            Ime::Enabled => {}
            Ime::Preedit(text, cursor) => {
                if text.is_empty() {
                    host.ime_cancel_composition();
                } else {
                    let len = text.encode_utf16().count() as u32;
                    let underline = cef::CompositionUnderline {
                        size: size_of::<cef::sys::_cef_composition_underline_t>(),
                        range: cef::Range { from: 0, to: len },
                        color: 0xFFFF_FFFF,
                        background_color: 0,
                        thick: 0,
                        style: cef::CompositionUnderlineStyle::SOLID,
                    };
                    let sel = cursor
                        .map(|(a, b)| cef::Range {
                            from: text[..a.min(text.len())].encode_utf16().count() as u32,
                            to: text[..b.min(text.len())].encode_utf16().count() as u32,
                        })
                        .unwrap_or(cef::Range { from: len, to: len });
                    let cef_text = cef::CefString::from(text.as_str());
                    host.ime_set_composition(
                        Some(&cef_text),
                        Some(&[underline]),
                        None,
                        Some(&sel),
                    );
                }
            }
            Ime::Commit(text) => {
                let cef_text = cef::CefString::from(text.as_str());
                host.ime_commit_text(Some(&cef_text), None, 0);
            }
            Ime::Disabled => {
                host.ime_cancel_composition();
            }
        }
    }
}

pub fn detect_clipboard_shortcut_parts(
    modifiers: u32,
    physical_key: PhysicalKey,
    logical_key: &Key,
) -> Option<ClipboardShortcut> {
    let ctrl = (modifiers & flag_bits(cef_event_flags_t::EVENTFLAG_CONTROL_DOWN)) != 0;
    let shift = (modifiers & flag_bits(cef_event_flags_t::EVENTFLAG_SHIFT_DOWN)) != 0;
    let alt = (modifiers & flag_bits(cef_event_flags_t::EVENTFLAG_ALT_DOWN)) != 0;
    let cmd = (modifiers & flag_bits(cef_event_flags_t::EVENTFLAG_COMMAND_DOWN)) != 0;
    if alt {
        return None;
    }

    let letter = match logical_key {
        Key::Character(s) if s.len() == 1 && s.as_bytes()[0].is_ascii_alphabetic() => {
            Some(s.as_bytes()[0].to_ascii_lowercase())
        }
        _ => match physical_key {
            PhysicalKey::Code(KeyCode::KeyC) => Some(b'c'),
            PhysicalKey::Code(KeyCode::KeyX) => Some(b'x'),
            PhysicalKey::Code(KeyCode::KeyV) => Some(b'v'),
            _ => None,
        },
    };

    let primary = if cfg!(target_os = "macos") {
        cmd && !ctrl
    } else {
        ctrl && !cmd
    };

    if primary {
        match letter {
            Some(b'c') if !shift => return Some(ClipboardShortcut::Copy),
            Some(b'x') if !shift => return Some(ClipboardShortcut::Cut),
            Some(b'v') => return Some(ClipboardShortcut::Paste),
            _ => {}
        }
    }

    #[cfg(not(target_os = "macos"))]
    match physical_key {
        PhysicalKey::Code(KeyCode::Insert) if shift && !ctrl && !cmd => {
            return Some(ClipboardShortcut::Paste);
        }
        PhysicalKey::Code(KeyCode::Insert) if ctrl && !shift && !cmd => {
            return Some(ClipboardShortcut::Copy);
        }
        PhysicalKey::Code(KeyCode::Delete) if shift && !ctrl && !cmd => {
            return Some(ClipboardShortcut::Cut);
        }
        _ => {}
    }

    None
}

pub fn winit_mods_to_cef(mods: ModifiersState) -> u32 {
    let mut flags = 0u32;
    if mods.shift_key() {
        flags |= flag_bits(cef_event_flags_t::EVENTFLAG_SHIFT_DOWN);
    }
    if mods.control_key() {
        flags |= flag_bits(cef_event_flags_t::EVENTFLAG_CONTROL_DOWN);
    }
    if mods.alt_key() {
        flags |= flag_bits(cef_event_flags_t::EVENTFLAG_ALT_DOWN);
    }
    if mods.super_key() {
        flags |= flag_bits(cef_event_flags_t::EVENTFLAG_COMMAND_DOWN);
    }
    flags
}

pub fn map_mouse_button(button: MouseButton) -> Option<(cef::MouseButtonType, u32)> {
    match button {
        MouseButton::Left => Some((
            cef::MouseButtonType::LEFT,
            flag_bits(cef_event_flags_t::EVENTFLAG_LEFT_MOUSE_BUTTON),
        )),
        MouseButton::Middle => Some((
            cef::MouseButtonType::MIDDLE,
            flag_bits(cef_event_flags_t::EVENTFLAG_MIDDLE_MOUSE_BUTTON),
        )),
        MouseButton::Right => Some((
            cef::MouseButtonType::RIGHT,
            flag_bits(cef_event_flags_t::EVENTFLAG_RIGHT_MOUSE_BUTTON),
        )),
        _ => None,
    }
}

pub fn map_key_code(code: KeyCode) -> i32 {
    match code {
        KeyCode::KeyA => 0x41,
        KeyCode::KeyB => 0x42,
        KeyCode::KeyC => 0x43,
        KeyCode::KeyD => 0x44,
        KeyCode::KeyE => 0x45,
        KeyCode::KeyF => 0x46,
        KeyCode::KeyG => 0x47,
        KeyCode::KeyH => 0x48,
        KeyCode::KeyI => 0x49,
        KeyCode::KeyJ => 0x4A,
        KeyCode::KeyK => 0x4B,
        KeyCode::KeyL => 0x4C,
        KeyCode::KeyM => 0x4D,
        KeyCode::KeyN => 0x4E,
        KeyCode::KeyO => 0x4F,
        KeyCode::KeyP => 0x50,
        KeyCode::KeyQ => 0x51,
        KeyCode::KeyR => 0x52,
        KeyCode::KeyS => 0x53,
        KeyCode::KeyT => 0x54,
        KeyCode::KeyU => 0x55,
        KeyCode::KeyV => 0x56,
        KeyCode::KeyW => 0x57,
        KeyCode::KeyX => 0x58,
        KeyCode::KeyY => 0x59,
        KeyCode::KeyZ => 0x5A,
        KeyCode::Digit0 | KeyCode::Numpad0 => 0x30,
        KeyCode::Digit1 | KeyCode::Numpad1 => 0x31,
        KeyCode::Digit2 | KeyCode::Numpad2 => 0x32,
        KeyCode::Digit3 | KeyCode::Numpad3 => 0x33,
        KeyCode::Digit4 | KeyCode::Numpad4 => 0x34,
        KeyCode::Digit5 | KeyCode::Numpad5 => 0x35,
        KeyCode::Digit6 | KeyCode::Numpad6 => 0x36,
        KeyCode::Digit7 | KeyCode::Numpad7 => 0x37,
        KeyCode::Digit8 | KeyCode::Numpad8 => 0x38,
        KeyCode::Digit9 | KeyCode::Numpad9 => 0x39,
        KeyCode::Enter | KeyCode::NumpadEnter => 0x0D,
        KeyCode::Escape => 0x1B,
        KeyCode::Backspace => 0x08,
        KeyCode::Tab => 0x09,
        KeyCode::Space => 0x20,
        KeyCode::ArrowLeft => 0x25,
        KeyCode::ArrowUp => 0x26,
        KeyCode::ArrowRight => 0x27,
        KeyCode::ArrowDown => 0x28,
        KeyCode::Insert => 0x2D,
        KeyCode::Delete => 0x2E,
        KeyCode::Home => 0x24,
        KeyCode::End => 0x23,
        KeyCode::PageUp => 0x21,
        KeyCode::PageDown => 0x22,
        KeyCode::ShiftLeft | KeyCode::ShiftRight => 0x10,
        KeyCode::ControlLeft | KeyCode::ControlRight => 0x11,
        KeyCode::AltLeft | KeyCode::AltRight => 0x12,
        KeyCode::SuperLeft | KeyCode::SuperRight => 0x5B,
        KeyCode::F1 => 0x70,
        KeyCode::F2 => 0x71,
        KeyCode::F3 => 0x72,
        KeyCode::F4 => 0x73,
        KeyCode::F5 => 0x74,
        KeyCode::F6 => 0x75,
        KeyCode::F7 => 0x76,
        KeyCode::F8 => 0x77,
        KeyCode::F9 => 0x78,
        KeyCode::F10 => 0x79,
        KeyCode::F11 => 0x7A,
        KeyCode::F12 => 0x7B,
        KeyCode::Semicolon => 0xBA,
        KeyCode::Equal => 0xBB,
        KeyCode::Comma => 0xBC,
        KeyCode::Minus => 0xBD,
        KeyCode::Period => 0xBE,
        KeyCode::Slash => 0xBF,
        KeyCode::Backquote => 0xC0,
        KeyCode::BracketLeft => 0xDB,
        KeyCode::Backslash => 0xDC,
        KeyCode::BracketRight => 0xDD,
        KeyCode::Quote => 0xDE,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_keys_and_modifiers() {
        assert_eq!(map_key_code(KeyCode::KeyA), 0x41);
        assert_eq!(map_key_code(KeyCode::Enter), 0x0D);
        assert_eq!(map_key_code(KeyCode::Escape), 0x1B);
        assert_eq!(map_key_code(KeyCode::ArrowUp), 0x26);
        assert_eq!(map_key_code(KeyCode::F11), 0x7A);

        let mods = ModifiersState::SHIFT | ModifiersState::CONTROL;
        let flags = winit_mods_to_cef(mods);
        assert_ne!(flags & flag_bits(cef_event_flags_t::EVENTFLAG_SHIFT_DOWN), 0);
        assert_ne!(flags & flag_bits(cef_event_flags_t::EVENTFLAG_CONTROL_DOWN), 0);
        assert_eq!(flags & flag_bits(cef_event_flags_t::EVENTFLAG_ALT_DOWN), 0);
    }

    #[test]
    fn converts_hidpi_and_tracks_multi_clicks() {
        let mut input = InputState::new(2.0);
        assert_eq!(input.physical_to_logical(PhysicalPosition::new(200.0, 100.0)), (100, 50));

        let t0 = Instant::now();
        assert_eq!(input.next_click_count(MouseButton::Left, (10, 10), t0), 1);
        assert_eq!(
            input.next_click_count(MouseButton::Left, (12, 11), t0 + Duration::from_millis(120)),
            2
        );
        assert_eq!(
            input.next_click_count(MouseButton::Left, (12, 11), t0 + Duration::from_millis(900)),
            1
        );
    }

    #[test]
    fn intercepts_clipboard_shortcuts_and_swallows_repeats_and_releases() {
        let mut input = InputState::new(1.0);
        let ctrl = if cfg!(target_os = "macos") {
            ModifiersState::SUPER
        } else {
            ModifiersState::CONTROL
        };
        let shift = ModifiersState::SHIFT;

        input.set_modifiers(ctrl);
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Paste)
        );
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                true,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Swallow
        );
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Released,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Swallow
        );
        // Subsequent release with no matched press forwards normally.
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Released,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Forward
        );

        // Ctrl+Shift+V pastes, Ctrl+C copies, Ctrl+X cuts, Ctrl+A and Alt+V forward.
        input.set_modifiers(ctrl | shift);
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("V".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Paste)
        );
        input.set_modifiers(ctrl);
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyC),
                &Key::Character("c".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Copy)
        );
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyX),
                &Key::Character("x".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Cut)
        );
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyA),
                &Key::Character("a".into()),
            ),
            KeyIntercept::Forward
        );
        input.set_modifiers(ModifiersState::ALT);
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Forward
        );

        // Dvorak logical key takes precedence over physical key.
        input.set_modifiers(ctrl);
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::Period),
                &Key::Character("v".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Paste)
        );
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("k".into()),
            ),
            KeyIntercept::Forward
        );

        // Non-Latin logical key falls back to physical key.
        assert_eq!(
            input.intercept_key_parts(
                ElementState::Pressed,
                false,
                PhysicalKey::Code(KeyCode::KeyV),
                &Key::Character("м".into()),
            ),
            KeyIntercept::Clipboard(ClipboardShortcut::Paste)
        );

        #[cfg(not(target_os = "macos"))]
        {
            input.set_modifiers(shift);
            assert_eq!(
                input.intercept_key_parts(
                    ElementState::Pressed,
                    false,
                    PhysicalKey::Code(KeyCode::Insert),
                    &Key::Named(winit::keyboard::NamedKey::Insert),
                ),
                KeyIntercept::Clipboard(ClipboardShortcut::Paste)
            );
            assert_eq!(
                input.intercept_key_parts(
                    ElementState::Pressed,
                    false,
                    PhysicalKey::Code(KeyCode::Delete),
                    &Key::Named(winit::keyboard::NamedKey::Delete),
                ),
                KeyIntercept::Clipboard(ClipboardShortcut::Cut)
            );
            input.set_modifiers(ctrl);
            assert_eq!(
                input.intercept_key_parts(
                    ElementState::Pressed,
                    false,
                    PhysicalKey::Code(KeyCode::Insert),
                    &Key::Named(winit::keyboard::NamedKey::Insert),
                ),
                KeyIntercept::Clipboard(ClipboardShortcut::Copy)
            );
        }
    }
}
