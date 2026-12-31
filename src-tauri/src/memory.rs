use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MEMORY_CLEAN_COOLDOWN_SECS: u64 = 8;

static LAST_CLEAN_EPOCH_SECS: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySnapshot {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub usage_percent: f32,
    pub platform_supported: bool,
    pub can_clean: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCleanResult {
    pub before_used_bytes: u64,
    pub after_used_bytes: u64,
    pub freed_bytes: u64,
    pub before_percent: f32,
    pub after_percent: f32,
    pub trimmed_processes: u32,
    pub limited_permission: bool,
    pub cooldown_remaining_secs: u64,
    pub supported: bool,
}

fn current_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn compute_usage_percent(used_bytes: u64, total_bytes: u64) -> f32 {
    if total_bytes == 0 {
        return 0.0;
    }
    ((used_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0) as f32
}

/// Checks whether the cooldown window has elapsed and atomically records `now_epoch` if allowed.
/// Returns `Ok(())` when the operation may proceed, or `Err(remaining_secs)` while in cooldown.
pub(crate) fn check_and_acquire_cooldown(
    last_epoch: &AtomicU64,
    now_epoch: u64,
    cooldown_secs: u64,
) -> Result<(), u64> {
    if cooldown_secs == 0 || now_epoch == 0 {
        return Ok(());
    }
    loop {
        let prev = last_epoch.load(Ordering::Acquire);
        if prev > 0 {
            let elapsed = now_epoch.saturating_sub(prev);
            if elapsed < cooldown_secs {
                return Err(cooldown_secs - elapsed);
            }
        }
        if last_epoch
            .compare_exchange(prev, now_epoch, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
        {
            return Ok(());
        }
    }
}

/// Parses Linux `/proc/meminfo` text into `(total_bytes, available_bytes)`.
#[cfg(any(target_os = "linux", test))]
pub(crate) fn parse_proc_meminfo(content: &str) -> Option<(u64, u64)> {
    let mut mem_total_kb: Option<u64> = None;
    let mut mem_available_kb: Option<u64> = None;
    let mut mem_free_kb: u64 = 0;
    let mut buffers_kb: u64 = 0;
    let mut cached_kb: u64 = 0;

    for line in content.lines() {
        let mut parts = line.split_whitespace();
        let Some(key) = parts.next() else {
            continue;
        };
        let Some(val_str) = parts.next() else {
            continue;
        };
        let Ok(val) = val_str.parse::<u64>() else {
            continue;
        };
        match key {
            "MemTotal:" => mem_total_kb = Some(val),
            "MemAvailable:" => mem_available_kb = Some(val),
            "MemFree:" => mem_free_kb = val,
            "Buffers:" => buffers_kb = val,
            "Cached:" => cached_kb = val,
            _ => {}
        }
    }

    let total_kb = mem_total_kb?;
    if total_kb == 0 {
        return None;
    }
    let avail_kb = mem_available_kb
        .unwrap_or_else(|| mem_free_kb.saturating_add(buffers_kb).saturating_add(cached_kb))
        .min(total_kb);
    Some((total_kb.saturating_mul(1024), avail_kb.saturating_mul(1024)))
}

#[cfg(windows)]
pub fn read_system_memory_snapshot() -> MemorySnapshot {
    #[repr(C)]
    struct MemoryStatusEx {
        dw_length: u32,
        dw_memory_load: u32,
        ull_total_phys: u64,
        ull_avail_phys: u64,
        ull_total_page_file: u64,
        ull_avail_page_file: u64,
        ull_total_virtual: u64,
        ull_avail_virtual: u64,
        ull_avail_extended_virtual: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(lp_buffer: *mut MemoryStatusEx) -> i32;
    }

    let mut status = MemoryStatusEx {
        dw_length: std::mem::size_of::<MemoryStatusEx>() as u32,
        dw_memory_load: 0,
        ull_total_phys: 0,
        ull_avail_phys: 0,
        ull_total_page_file: 0,
        ull_avail_page_file: 0,
        ull_total_virtual: 0,
        ull_avail_virtual: 0,
        ull_avail_extended_virtual: 0,
    };

    let ok = unsafe { GlobalMemoryStatusEx(&mut status) };
    if ok == 0 || status.ull_total_phys == 0 {
        return MemorySnapshot {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            usage_percent: 0.0,
            platform_supported: false,
            can_clean: false,
        };
    }

    let total_bytes = status.ull_total_phys;
    let available_bytes = status.ull_avail_phys.min(total_bytes);
    let used_bytes = total_bytes.saturating_sub(available_bytes);
    let usage_percent = compute_usage_percent(used_bytes, total_bytes);

    MemorySnapshot {
        total_bytes,
        used_bytes,
        available_bytes,
        usage_percent,
        platform_supported: true,
        can_clean: true,
    }
}

#[cfg(target_os = "macos")]
pub fn read_system_memory_snapshot() -> MemorySnapshot {
    const HOST_VM_INFO64: i32 = 4;
    const KERN_SUCCESS: i32 = 0;

    #[repr(C)]
    #[derive(Default)]
    struct VmStatistics64 {
        free_count: u32,
        active_count: u32,
        inactive_count: u32,
        wire_count: u32,
        zero_fill_count: u64,
        reactivations: u64,
        pageins: u64,
        pageouts: u64,
        faults: u64,
        cow_faults: u64,
        lookups: u64,
        hits: u64,
        purges: u64,
        purgeable_count: u32,
        speculative_count: u32,
        decompressions: u64,
        compressions: u64,
        swapins: u64,
        swapouts: u64,
        compressor_page_count: u32,
        throttled_count: u32,
        external_page_count: u32,
        internal_page_count: u32,
        total_uncompressed_pages_in_compressor: u64,
    }

    extern "C" {
        fn sysctlbyname(
            name: *const core::ffi::c_char,
            oldp: *mut core::ffi::c_void,
            oldlenp: *mut usize,
            newp: *mut core::ffi::c_void,
            newlen: usize,
        ) -> i32;
        fn mach_host_self() -> u32;
        fn host_page_size(host: u32, out_page_size: *mut usize) -> i32;
        fn host_statistics64(
            host: u32,
            flavor: i32,
            host_info64_out: *mut i32,
            host_info64_out_cnt: *mut u32,
        ) -> i32;
    }

    let mut total_bytes: u64 = 0;
    let mut len = std::mem::size_of::<u64>();
    let sysctl_ok = unsafe {
        sysctlbyname(
            b"hw.memsize\0".as_ptr() as *const core::ffi::c_char,
            (&mut total_bytes as *mut u64).cast(),
            &mut len,
            std::ptr::null_mut(),
            0,
        )
    };
    if sysctl_ok != 0 || total_bytes == 0 {
        return MemorySnapshot {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            usage_percent: 0.0,
            platform_supported: false,
            can_clean: false,
        };
    }

    let host = unsafe { mach_host_self() };
    let mut page_size: usize = 4096;
    let _ = unsafe { host_page_size(host, &mut page_size) };
    if page_size == 0 {
        page_size = 4096;
    }

    let mut vm_stat = VmStatistics64::default();
    let mut count = (std::mem::size_of::<VmStatistics64>() / std::mem::size_of::<u32>()) as u32;
    let kr = unsafe {
        host_statistics64(
            host,
            HOST_VM_INFO64,
            (&mut vm_stat as *mut VmStatistics64).cast(),
            &mut count,
        )
    };
    if kr != KERN_SUCCESS {
        return MemorySnapshot {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            usage_percent: 0.0,
            platform_supported: false,
            can_clean: false,
        };
    }

    let avail_pages = (vm_stat.free_count as u64)
        .saturating_add(vm_stat.inactive_count as u64)
        .saturating_add(vm_stat.speculative_count as u64);
    let available_bytes = avail_pages
        .saturating_mul(page_size as u64)
        .min(total_bytes);
    let used_bytes = total_bytes.saturating_sub(available_bytes);
    let usage_percent = compute_usage_percent(used_bytes, total_bytes);

    MemorySnapshot {
        total_bytes,
        used_bytes,
        available_bytes,
        usage_percent,
        platform_supported: true,
        can_clean: true,
    }
}

#[cfg(target_os = "linux")]
pub fn read_system_memory_snapshot() -> MemorySnapshot {
    let Ok(content) = std::fs::read_to_string("/proc/meminfo") else {
        return MemorySnapshot {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            usage_percent: 0.0,
            platform_supported: false,
            can_clean: false,
        };
    };
    let Some((total_bytes, available_bytes)) = parse_proc_meminfo(&content) else {
        return MemorySnapshot {
            total_bytes: 0,
            used_bytes: 0,
            available_bytes: 0,
            usage_percent: 0.0,
            platform_supported: false,
            can_clean: false,
        };
    };
    let used_bytes = total_bytes.saturating_sub(available_bytes);
    let usage_percent = compute_usage_percent(used_bytes, total_bytes);
    MemorySnapshot {
        total_bytes,
        used_bytes,
        available_bytes,
        usage_percent,
        platform_supported: true,
        can_clean: true,
    }
}

#[cfg(all(not(windows), not(target_os = "macos"), not(target_os = "linux")))]
pub fn read_system_memory_snapshot() -> MemorySnapshot {
    MemorySnapshot {
        total_bytes: 0,
        used_bytes: 0,
        available_bytes: 0,
        usage_percent: 0.0,
        platform_supported: false,
        can_clean: false,
    }
}

#[cfg(windows)]
fn clean_system_memory_platform() -> MemoryCleanResult {
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: isize = -1;
    const PROCESS_SET_QUOTA: u32 = 0x0100;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const SYSTEM_MEMORY_LIST_INFORMATION: i32 = 80;
    const MEMORY_PURGE_STANDBY_LIST: i32 = 4;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    type NtSetSystemInformationFn =
        unsafe extern "system" fn(i32, *mut core::ffi::c_void, u32) -> i32;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
        fn SetProcessWorkingSetSize(
            h_process: isize,
            dw_minimum_working_set_size: usize,
            dw_maximum_working_set_size: usize,
        ) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
        fn GetModuleHandleW(lp_module_name: *const u16) -> isize;
        fn GetProcAddress(h_module: isize, lp_proc_name: *const u8) -> isize;
    }

    let before = read_system_memory_snapshot();
    let self_pid = std::process::id();
    let mut trimmed_processes: u32 = 0;

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot != INVALID_HANDLE_VALUE && snapshot != 0 {
            let mut entry = ProcessEntry32W {
                dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
                cnt_usage: 0,
                th32_process_id: 0,
                th32_default_heap_id: 0,
                th32_module_id: 0,
                cnt_threads: 0,
                th32_parent_process_id: 0,
                pc_pri_class_base: 0,
                dw_flags: 0,
                sz_exe_file: [0u16; 260],
            };
            if Process32FirstW(snapshot, &mut entry) != 0 {
                loop {
                    let pid = entry.th32_process_id;
                    if pid != 0 && pid != self_pid {
                        let handle = OpenProcess(
                            PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                            0,
                            pid,
                        );
                        if handle != 0 {
                            if SetProcessWorkingSetSize(handle, usize::MAX, usize::MAX) != 0 {
                                trimmed_processes = trimmed_processes.saturating_add(1);
                            }
                            let _ = CloseHandle(handle);
                        }
                    }
                    if Process32NextW(snapshot, &mut entry) == 0 {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snapshot);
        }
    }

    // Attempt standby list purge via ntdll!NtSetSystemInformation without ever triggering UAC.
    // Non-elevated callers receive STATUS_PRIVILEGE_NOT_HELD and degrade gracefully.
    let limited_permission = unsafe {
        let ntdll_wide: Vec<u16> = "ntdll.dll\0".encode_utf16().collect();
        let h_ntdll = GetModuleHandleW(ntdll_wide.as_ptr());
        if h_ntdll != 0 {
            let proc_addr = GetProcAddress(h_ntdll, b"NtSetSystemInformation\0".as_ptr());
            if proc_addr != 0 {
                let nt_set_sys_info: NtSetSystemInformationFn = std::mem::transmute(proc_addr);
                let mut cmd: i32 = MEMORY_PURGE_STANDBY_LIST;
                let status = nt_set_sys_info(
                    SYSTEM_MEMORY_LIST_INFORMATION,
                    (&mut cmd as *mut i32).cast(),
                    std::mem::size_of::<i32>() as u32,
                );
                status != 0
            } else {
                true
            }
        } else {
            true
        }
    };

    std::thread::sleep(std::time::Duration::from_millis(150));
    let after = read_system_memory_snapshot();
    let freed_bytes = before.used_bytes.saturating_sub(after.used_bytes);

    MemoryCleanResult {
        before_used_bytes: before.used_bytes,
        after_used_bytes: after.used_bytes,
        freed_bytes,
        before_percent: before.usage_percent,
        after_percent: after.usage_percent,
        trimmed_processes,
        limited_permission,
        cooldown_remaining_secs: 0,
        supported: before.platform_supported,
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn clean_system_memory_platform() -> MemoryCleanResult {
    let before = read_system_memory_snapshot();
    let after = read_system_memory_snapshot();
    let freed_bytes = before.used_bytes.saturating_sub(after.used_bytes);
    MemoryCleanResult {
        before_used_bytes: before.used_bytes,
        after_used_bytes: after.used_bytes,
        freed_bytes,
        before_percent: before.usage_percent,
        after_percent: after.usage_percent,
        trimmed_processes: 0,
        limited_permission: true,
        cooldown_remaining_secs: 0,
        supported: before.platform_supported,
    }
}

#[cfg(all(not(windows), not(target_os = "macos"), not(target_os = "linux")))]
fn clean_system_memory_platform() -> MemoryCleanResult {
    let before = read_system_memory_snapshot();
    MemoryCleanResult {
        before_used_bytes: before.used_bytes,
        after_used_bytes: before.used_bytes,
        freed_bytes: 0,
        before_percent: before.usage_percent,
        after_percent: before.usage_percent,
        trimmed_processes: 0,
        limited_permission: true,
        cooldown_remaining_secs: 0,
        supported: false,
    }
}

fn clean_system_memory_blocking() -> MemoryCleanResult {
    let now = current_epoch_secs();
    if let Err(remaining) =
        check_and_acquire_cooldown(&LAST_CLEAN_EPOCH_SECS, now, MEMORY_CLEAN_COOLDOWN_SECS)
    {
        let snap = read_system_memory_snapshot();
        return MemoryCleanResult {
            before_used_bytes: snap.used_bytes,
            after_used_bytes: snap.used_bytes,
            freed_bytes: 0,
            before_percent: snap.usage_percent,
            after_percent: snap.usage_percent,
            trimmed_processes: 0,
            limited_permission: false,
            cooldown_remaining_secs: remaining,
            supported: snap.platform_supported,
        };
    }
    clean_system_memory_platform()
}

#[tauri::command]
pub fn get_system_memory_status() -> MemorySnapshot {
    read_system_memory_snapshot()
}

#[tauri::command]
pub async fn clean_system_memory() -> MemoryCleanResult {
    tauri::async_runtime::spawn_blocking(clean_system_memory_blocking)
        .await
        .unwrap_or_else(|_| {
            let snap = read_system_memory_snapshot();
            MemoryCleanResult {
                before_used_bytes: snap.used_bytes,
                after_used_bytes: snap.used_bytes,
                freed_bytes: 0,
                before_percent: snap.usage_percent,
                after_percent: snap.usage_percent,
                trimmed_processes: 0,
                limited_permission: true,
                cooldown_remaining_secs: 0,
                supported: snap.platform_supported,
            }
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_status_invariants_hold() {
        let snap = get_system_memory_status();
        if cfg!(any(windows, target_os = "macos", target_os = "linux")) {
            assert!(snap.platform_supported);
            assert!(snap.can_clean);
            assert!(snap.total_bytes > 0);
            assert!(snap.used_bytes <= snap.total_bytes);
            assert!(snap.available_bytes <= snap.total_bytes);
            assert_eq!(
                snap.used_bytes.saturating_add(snap.available_bytes),
                snap.total_bytes
            );
            assert!(snap.usage_percent >= 0.0 && snap.usage_percent <= 100.0);
        }
    }

    #[test]
    fn cooldown_debounce_enforces_window() {
        let slot = AtomicU64::new(0);
        let cd = MEMORY_CLEAN_COOLDOWN_SECS;
        assert_eq!(cd, 8);
        assert_eq!(check_and_acquire_cooldown(&slot, 1_000, cd), Ok(()));
        assert_eq!(slot.load(Ordering::Acquire), 1_000);

        // Immediately after: 8s remaining
        assert_eq!(check_and_acquire_cooldown(&slot, 1_000, cd), Err(8));
        // 3s later: 5s remaining, slot unchanged
        assert_eq!(check_and_acquire_cooldown(&slot, 1_003, cd), Err(5));
        assert_eq!(slot.load(Ordering::Acquire), 1_000);
        // 7s later: 1s remaining
        assert_eq!(check_and_acquire_cooldown(&slot, 1_007, cd), Err(1));
        // 8s later: allowed again and updates slot
        assert_eq!(check_and_acquire_cooldown(&slot, 1_008, cd), Ok(()));
        assert_eq!(slot.load(Ordering::Acquire), 1_008);
    }

    #[test]
    fn proc_meminfo_parser_handles_available_and_fallback() {
        let with_avail = "\
MemTotal:       16384000 kB
MemFree:         2000000 kB
MemAvailable:    8192000 kB
Buffers:          500000 kB
Cached:          4000000 kB
";
        let (total, avail) = parse_proc_meminfo(with_avail).expect("should parse MemAvailable");
        assert_eq!(total, 16_384_000 * 1024);
        assert_eq!(avail, 8_192_000 * 1024);

        let without_avail = "\
MemTotal:       10000000 kB
MemFree:         1000000 kB
Buffers:          500000 kB
Cached:          2500000 kB
";
        let (total2, avail2) = parse_proc_meminfo(without_avail).expect("should parse fallback");
        assert_eq!(total2, 10_000_000 * 1024);
        assert_eq!(avail2, 4_000_000 * 1024);
    }
}
