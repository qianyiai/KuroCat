use crate::{input_hook, AppState};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, Listener, Manager};

pub const TRACKPAD_ACTIVE_GRACE_MS: u64 = 350;
pub const TRACKPAD_SCROLL_GRACE_MS: u64 = 450;

const MODE_AUTO: u8 = 0;
const MODE_MOUSE: u8 = 1;
const MODE_TRACKPAD: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PointerMode {
    Auto,
    Mouse,
    Trackpad,
}

impl PointerMode {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "mouse" => Self::Mouse,
            "trackpad" => Self::Trackpad,
            _ => Self::Auto,
        }
    }

    fn as_u8(self) -> u8 {
        match self {
            Self::Auto => MODE_AUTO,
            Self::Mouse => MODE_MOUSE,
            Self::Trackpad => MODE_TRACKPAD,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PointerSignal {
    Ignore,
    Mouse,
    Trackpad,
}

#[derive(Clone, Copy, Debug, Serialize)]
struct TrackpadActivePayload {
    active: bool,
}

#[derive(Clone, Copy, Debug)]
struct AutoPointerState {
    mode: PointerMode,
    auto_trackpad_active: bool,
    last_seen_gesture_ms: u64,
}

impl AutoPointerState {
    fn new(mode: PointerMode) -> Self {
        Self {
            mode,
            auto_trackpad_active: mode == PointerMode::Trackpad,
            last_seen_gesture_ms: 0,
        }
    }

    fn apply_mode(&mut self, next: PointerMode) -> Option<bool> {
        let prev = self.auto_trackpad_active;
        self.mode = next;
        match next {
            PointerMode::Mouse => self.auto_trackpad_active = false,
            PointerMode::Trackpad => self.auto_trackpad_active = true,
            PointerMode::Auto => {}
        }
        (self.auto_trackpad_active != prev).then_some(self.auto_trackpad_active)
    }

    fn on_gesture_timestamp(
        &mut self,
        gesture_ms: u64,
        now_ms: u64,
        grace_ms: u64,
    ) -> Option<bool> {
        if gesture_ms == 0 || gesture_ms <= self.last_seen_gesture_ms {
            return None;
        }
        self.last_seen_gesture_ms = gesture_ms;
        let is_fresh = now_ms >= gesture_ms && now_ms.saturating_sub(gesture_ms) <= grace_ms;
        if self.mode == PointerMode::Auto && is_fresh && !self.auto_trackpad_active {
            self.auto_trackpad_active = true;
            return Some(true);
        }
        None
    }

    fn on_pointer_signal(&mut self, signal: PointerSignal) -> Option<bool> {
        if self.mode != PointerMode::Auto {
            return None;
        }
        match signal {
            PointerSignal::Trackpad if !self.auto_trackpad_active => {
                self.auto_trackpad_active = true;
                Some(true)
            }
            PointerSignal::Mouse if self.auto_trackpad_active => {
                self.auto_trackpad_active = false;
                Some(false)
            }
            _ => None,
        }
    }

    fn effective_trackpad(&self) -> bool {
        match self.mode {
            PointerMode::Auto => self.auto_trackpad_active,
            PointerMode::Mouse => false,
            PointerMode::Trackpad => true,
        }
    }
}

pub fn classify_pointer_event(pad_recent_or_touch: bool) -> PointerSignal {
    if pad_recent_or_touch {
        PointerSignal::Trackpad
    } else {
        PointerSignal::Mouse
    }
}

pub fn classify_scroll_event(is_momentum: bool, pad_recent_or_touch: bool) -> PointerSignal {
    if is_momentum {
        PointerSignal::Ignore
    } else if pad_recent_or_touch {
        PointerSignal::Trackpad
    } else {
        PointerSignal::Mouse
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct PadPoint {
    id: i32,
    x: f32,
    y: f32,
}

extern "C" {
    fn kc_pad_start() -> i32;
    fn kc_pad_stop();
    fn kc_pad_device_count() -> i32;
    fn kc_pad_snapshot(out: *mut PadPoint) -> i32;
    fn kc_pad_click(out: *mut PadPoint) -> bool;
    fn kc_pad_now_ms() -> u64;
    fn kc_pad_has_active_touch() -> bool;
    fn kc_pad_is_recent(window_ms: u64) -> bool;
    fn kc_pad_last_gesture_ms() -> u64;
}

pub static UNAVAILABLE: AtomicBool = AtomicBool::new(false);
static POINTER_MODE: AtomicU8 = AtomicU8::new(MODE_AUTO);
static AUTO_TRACKPAD_ACTIVE: AtomicBool = AtomicBool::new(false);
static AUTO_STATE: OnceLock<Mutex<AutoPointerState>> = OnceLock::new();

fn auto_state() -> &'static Mutex<AutoPointerState> {
    AUTO_STATE.get_or_init(|| Mutex::new(AutoPointerState::new(PointerMode::Auto)))
}

fn emit_trackpad_active(app: &AppHandle, active: bool) {
    let _ = app.emit("kuro-trackpad-active", TrackpadActivePayload { active });
}

pub fn is_auto_trackpad_active() -> bool {
    AUTO_TRACKPAD_ACTIVE.load(Ordering::Relaxed)
}

pub fn set_pointer_mode(app: &AppHandle, raw_mode: &str) {
    let next = PointerMode::parse(raw_mode);
    let changed = {
        let mut st = auto_state().lock().unwrap();
        let diff = st.apply_mode(next);
        POINTER_MODE.store(next.as_u8(), Ordering::Relaxed);
        AUTO_TRACKPAD_ACTIVE.store(st.auto_trackpad_active, Ordering::Relaxed);
        diff
    };
    if let Some(active) = changed {
        emit_trackpad_active(app, active);
    }
}

/// Lock-free hot-path classifier invoked from macOS `CGEventTap`.
pub fn classify_mouse_move() -> PointerSignal {
    if POINTER_MODE.load(Ordering::Relaxed) != MODE_AUTO || input_hook::trackpad_suspended() {
        return PointerSignal::Ignore;
    }
    classify_pointer_event(unsafe { kc_pad_is_recent(TRACKPAD_ACTIVE_GRACE_MS) })
}

/// Lock-free hot-path classifier for macOS mouse button down events (preserves Force Click on a
/// stationary resting finger).
pub fn classify_mouse_down() -> PointerSignal {
    if POINTER_MODE.load(Ordering::Relaxed) != MODE_AUTO || input_hook::trackpad_suspended() {
        return PointerSignal::Ignore;
    }
    let from_pad =
        unsafe { kc_pad_has_active_touch() || kc_pad_is_recent(TRACKPAD_ACTIVE_GRACE_MS) };
    classify_pointer_event(from_pad)
}

/// Lock-free hot-path classifier for macOS scroll wheel events (ignores inertial momentum so
/// lifting fingers after a swipe never flickers to mouse).
pub fn classify_mouse_wheel(is_momentum: bool) -> PointerSignal {
    if POINTER_MODE.load(Ordering::Relaxed) != MODE_AUTO || input_hook::trackpad_suspended() {
        return PointerSignal::Ignore;
    }
    let from_pad = !is_momentum
        && unsafe { kc_pad_has_active_touch() || kc_pad_is_recent(TRACKPAD_SCROLL_GRACE_MS) };
    classify_scroll_event(is_momentum, from_pad)
}

pub fn notify_pointer_signal(app: &AppHandle, signal: PointerSignal) {
    if signal == PointerSignal::Ignore
        || POINTER_MODE.load(Ordering::Relaxed) != MODE_AUTO
        || input_hook::trackpad_suspended()
    {
        return;
    }
    let current = AUTO_TRACKPAD_ACTIVE.load(Ordering::Relaxed);
    if (signal == PointerSignal::Trackpad && current)
        || (signal == PointerSignal::Mouse && !current)
    {
        return;
    }
    let changed = {
        let mut st = auto_state().lock().unwrap();
        let diff = st.on_pointer_signal(signal);
        AUTO_TRACKPAD_ACTIVE.store(st.auto_trackpad_active, Ordering::Relaxed);
        diff
    };
    if let Some(active) = changed {
        emit_trackpad_active(app, active);
    }
}

pub fn click_point() -> Option<PadPoint> {
    let mut point = PadPoint::default();
    (!input_hook::trackpad_suspended() && unsafe { kc_pad_click(&mut point) }).then_some(point)
}

pub fn watch(app: AppHandle) {
    let settings = app.state::<AppState>().settings.clone();
    let initial_mode = PointerMode::parse(&settings.lock().unwrap().pointer_mode);
    {
        let mut st = auto_state().lock().unwrap();
        *st = AutoPointerState::new(initial_mode);
        POINTER_MODE.store(initial_mode.as_u8(), Ordering::Relaxed);
        AUTO_TRACKPAD_ACTIVE.store(st.auto_trackpad_active, Ordering::Relaxed);
    }

    let (send, recv) = mpsc::channel();
    app.listen("kuro-settings", move |event| {
        if let Ok(value) = serde_json::from_str::<crate::config::AppSettings>(event.payload()) {
            let _ = send.send(PointerMode::parse(&value.pointer_mode));
        }
    });
    std::thread::spawn(move || {
        let mut mode = initial_mode;
        let mut active = false;
        let mut bound_devices: i32 = -1;
        let mut last_wall = SystemTime::now();
        let mut last_hotplug_check = Instant::now();
        let mut last_touch_at: Option<Instant> = None;
        let mut previous = Vec::new();
        let mut sample = [PadPoint::default(); 16];
        loop {
            if crate::macos_window::is_display_sleeping() {
                match recv.recv_timeout(Duration::from_millis(500)) {
                    Ok(value) => {
                        mode = value;
                        set_pointer_mode_enum(&app, mode);
                        continue;
                    }
                    Err(RecvTimeoutError::Timeout) => continue,
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            let now = Instant::now();
            let wall_now = SystemTime::now();
            // Recover seamlessly after macOS sleep/wake (Instant pauses during sleep, SystemTime advances).
            if active
                && wall_now
                    .duration_since(last_wall)
                    .map(|d| d > Duration::from_secs(3))
                    .unwrap_or(false)
            {
                unsafe { kc_pad_stop() };
                active = false;
                bound_devices = -1;
            }
            last_wall = wall_now;

            let wanted = mode != PointerMode::Mouse && !input_hook::trackpad_suspended();
            // Periodically detect Bluetooth/USB Magic Trackpad connect/disconnect while idle.
            // Keep polling infrequent (20s) to minimize private `MTDeviceCreateList` IOKit churn (#161).
            if wanted
                && active
                && previous.is_empty()
                && now.saturating_duration_since(last_hotplug_check) >= Duration::from_secs(20)
            {
                last_hotplug_check = now;
                let current_devices = unsafe { kc_pad_device_count() };
                if current_devices >= 0 && current_devices != bound_devices {
                    unsafe { kc_pad_stop() };
                    active = false;
                    bound_devices = -1;
                }
            }

            if wanted && !active {
                active = unsafe { kc_pad_start() } == 0;
                bound_devices = if active {
                    unsafe { kc_pad_device_count() }
                } else {
                    -1
                };
                last_hotplug_check = now;
            } else if !wanted && active {
                unsafe { kc_pad_stop() };
                active = false;
                bound_devices = -1;
            }
            // Only warn about unavailable touch positions when the user explicitly forced trackpad mode.
            let unavailable = mode == PointerMode::Trackpad && wanted && !active;
            if UNAVAILABLE.swap(unavailable, Ordering::Relaxed) != unavailable {
                let _ = app.emit("kuro-trackpad-unavailable", unavailable);
            }

            if active && mode == PointerMode::Auto && !input_hook::trackpad_suspended() {
                let gesture_ms = unsafe { kc_pad_last_gesture_ms() };
                if gesture_ms != 0 {
                    let now_ms = unsafe { kc_pad_now_ms() };
                    let activated = {
                        let mut st = auto_state().lock().unwrap();
                        let diff =
                            st.on_gesture_timestamp(gesture_ms, now_ms, TRACKPAD_ACTIVE_GRACE_MS);
                        AUTO_TRACKPAD_ACTIVE.store(st.auto_trackpad_active, Ordering::Relaxed);
                        diff
                    };
                    if let Some(true) = activated {
                        emit_trackpad_active(&app, true);
                    }
                }
            }

            let effective = {
                let st = auto_state().lock().unwrap();
                st.effective_trackpad()
            };

            let count = if active && effective {
                (unsafe { kc_pad_snapshot(sample.as_mut_ptr()) }) as usize
            } else {
                0
            };
            let frame = &sample[..count.min(sample.len())];
            if !frame.is_empty() {
                last_touch_at = Some(now);
            }
            if !effective {
                previous.clear();
            } else if previous.as_slice() != frame {
                previous.clear();
                previous.extend_from_slice(frame);
                let event = input_hook::InputEvent::Trackpad {
                    points: previous.clone(),
                };
                crate::obs::broadcast_input(&event);
                // Dispatch directly via cached `WebviewWindow::eval(&self)` to avoid
                // `app.emit_to()`'s `tao::EventLoopProxy::clone()` leak on macOS (#161).
                let dispatched = serde_json::to_string(&event).ok().is_some_and(|json| {
                    crate::macos_window::eval_main_json_dispatch("__kuroDispatchInput", &json)
                });
                if !dispatched {
                    let _ = app.emit_to("main", "kuro-input", event.clone());
                }
                if crate::is_live_window_open() {
                    let _ = app.emit_to("live", "kuro-input", event);
                }
            }
            if mode != PointerMode::Mouse {
                let delay = if active {
                    if !effective {
                        40
                    } else if !previous.is_empty()
                        || last_touch_at.is_some_and(|t| {
                            now.saturating_duration_since(t) < Duration::from_secs(2)
                        })
                    {
                        16
                    } else {
                        40
                    }
                } else if mode == PointerMode::Auto {
                    10000
                } else if unavailable {
                    3000
                } else {
                    200
                };
                match recv.recv_timeout(Duration::from_millis(delay)) {
                    Ok(value) => {
                        mode = value;
                        set_pointer_mode_enum(&app, mode);
                    }
                    Err(RecvTimeoutError::Timeout) => (),
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            } else if let Ok(value) = recv.recv() {
                mode = value;
                set_pointer_mode_enum(&app, mode);
            } else {
                break;
            }
        }
        if active {
            unsafe { kc_pad_stop() };
        }
    });
}

fn set_pointer_mode_enum(app: &AppHandle, next: PointerMode) {
    let changed = {
        let mut st = auto_state().lock().unwrap();
        let diff = st.apply_mode(next);
        POINTER_MODE.store(next.as_u8(), Ordering::Relaxed);
        AUTO_TRACKPAD_ACTIVE.store(st.auto_trackpad_active, Ordering::Relaxed);
        diff
    };
    if let Some(active) = changed {
        emit_trackpad_active(app, active);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_switches_between_trackpad_and_mouse_without_stale_flicker() {
        let mut st = AutoPointerState::new(PointerMode::Auto);
        assert!(!st.effective_trackpad());

        // Fresh gesture switches from mouse -> trackpad.
        assert_eq!(
            st.on_gesture_timestamp(1000, 1020, TRACKPAD_ACTIVE_GRACE_MS),
            Some(true)
        );
        assert!(st.effective_trackpad());

        // Stale duplicate gesture timestamp is a no-op.
        assert_eq!(
            st.on_gesture_timestamp(1000, 1050, TRACKPAD_ACTIVE_GRACE_MS),
            None
        );

        // Momentum scroll is ignored and keeps trackpad active.
        assert_eq!(
            st.on_pointer_signal(classify_scroll_event(true, false)),
            None
        );
        assert!(st.effective_trackpad());

        // Mouse event after grace period switches trackpad -> mouse.
        assert_eq!(
            st.on_pointer_signal(classify_pointer_event(false)),
            Some(false)
        );
        assert!(!st.effective_trackpad());

        // Delayed poll seeing an already-consumed or expired gesture cannot bounce back.
        assert_eq!(
            st.on_gesture_timestamp(1000, 1600, TRACKPAD_ACTIVE_GRACE_MS),
            None
        );
        assert_eq!(
            st.on_gesture_timestamp(1100, 1600, TRACKPAD_ACTIVE_GRACE_MS),
            None
        );
        assert!(!st.effective_trackpad());

        // Non-momentum trackpad click/scroll switches mouse -> trackpad.
        assert_eq!(
            st.on_pointer_signal(classify_scroll_event(false, true)),
            Some(true)
        );
        assert!(st.effective_trackpad());

        // Forced mouse/trackpad modes ignore auto signals.
        assert_eq!(st.apply_mode(PointerMode::Mouse), Some(false));
        assert_eq!(
            st.on_pointer_signal(classify_pointer_event(true)),
            None
        );
        assert_eq!(
            st.on_gesture_timestamp(2000, 2005, TRACKPAD_ACTIVE_GRACE_MS),
            None
        );
        assert!(!st.effective_trackpad());

        assert_eq!(st.apply_mode(PointerMode::Trackpad), Some(true));
        assert_eq!(
            st.on_pointer_signal(classify_pointer_event(false)),
            None
        );
        assert!(st.effective_trackpad());

        // Switching trackpad -> auto preserves trackpad until mouse input arrives.
        assert_eq!(st.apply_mode(PointerMode::Auto), None);
        assert!(st.effective_trackpad());
        assert_eq!(
            st.on_pointer_signal(classify_pointer_event(false)),
            Some(false)
        );
        assert!(!st.effective_trackpad());
    }

    #[test]
    fn pointer_mode_parser_normalizes_unknown_values_to_auto() {
        assert_eq!(PointerMode::parse("mouse"), PointerMode::Mouse);
        assert_eq!(PointerMode::parse(" Trackpad "), PointerMode::Trackpad);
        assert_eq!(PointerMode::parse("auto"), PointerMode::Auto);
        assert_eq!(PointerMode::parse(""), PointerMode::Auto);
        assert_eq!(PointerMode::parse("something-else"), PointerMode::Auto);
    }
}
