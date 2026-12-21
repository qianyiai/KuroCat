use tauri::{AppHandle, Manager, PhysicalPosition};

use crate::{config, skills::SkillWindowSpec, AppState};

pub const LABEL: &str = "skill-host-companion";
pub const WIDTH: f64 = 106.0;
pub const HEIGHT: f64 = 126.0;

pub fn supported(spec: &SkillWindowSpec) -> bool {
    #[cfg(windows)]
    if crate::win_needs_win7_ulw() {
        return false;
    }
    spec.companion && spec.mode.eq_ignore_ascii_case("panel")
}

pub fn active_id(app: &AppHandle) -> Option<String> {
    let url = app.get_webview_window(LABEL)?.url().ok()?;
    url.query_pairs()
        .find(|(key, _)| key == "skill")
        .map(|(_, id)| id.into_owned())
}

pub fn open(app: &AppHandle, id: &str) -> Result<(), String> {
    if !crate::skills::get_installed_skill(id)
        .is_some_and(|skill| skill.enabled && supported(&skill.window))
    {
        return Ok(());
    }
    if active_id(app).as_deref() != Some(id) {
        crate::open_skill_host_window_blocking(app, LABEL, id, "", None)?;
    }
    let state = app.state::<AppState>();
    let (on_top, yield_fullscreen) = {
        let mut settings = state.settings.lock().map_err(|e| e.to_string())?;
        if !crate::skills::is_dev_skill_id(id) && settings.skill_companion_id.as_deref() != Some(id)
        {
            settings.skill_companion_id = Some(id.to_owned());
            config::save_settings(&settings);
        }
        (settings.always_on_top, settings.yield_on_fullscreen)
    };
    sync_always_on_top(app, on_top, yield_fullscreen);
    sync_visibility(app, crate::is_pet_visible(app));
    Ok(())
}

pub fn forget(app: &AppHandle, id: &str) {
    if active_id(app).as_deref() == Some(id) {
        close(app);
    }
    let state = app.state::<AppState>();
    if let Ok(mut settings) = state.settings.lock() {
        if settings.skill_companion_id.as_deref() == Some(id) {
            settings.skill_companion_id = None;
            config::save_settings(&settings);
        }
    };
}

pub fn sync_position(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let Some((pet, work_area, scale)) = crate::current_pet_visual_rect_and_monitor(app) else {
        return;
    };
    let size = (
        (WIDTH * scale).round() as i32,
        (HEIGHT * scale).round() as i32,
    );
    let gap = (6.0 * scale).round() as i32;
    let padding = (8.0 * scale).round() as i32;
    let (x, _, _) =
        crate::aquarium_window::compute_aquarium_dock_pos(pet, work_area, size, gap, padding);
    let top = work_area.1 + padding;
    let bottom = (work_area.1 + work_area.3 - size.1 - padding).max(top);
    let y = (pet.1 + pet.3 - size.1).clamp(top, bottom);
    if window.outer_position().ok() != Some(PhysicalPosition::new(x, y)) {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn sync_visibility(app: &AppHandle, visible: bool) {
    if let Some(window) = app.get_webview_window(LABEL) {
        if visible {
            sync_position(app);
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }
}

pub fn sync_always_on_top(app: &AppHandle, on_top: bool, yield_on_fullscreen: bool) {
    if let Some(window) = app.get_webview_window(LABEL) {
        #[cfg(target_os = "macos")]
        crate::macos_window::configure_fullscreen(&window, on_top, yield_on_fullscreen);
        #[cfg(not(target_os = "macos"))]
        {
            let _ = yield_on_fullscreen;
            let _ = window.set_always_on_top(on_top);
        }
    }
}

pub fn close(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}
