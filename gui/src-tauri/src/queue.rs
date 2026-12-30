//! Collects the state of the CUPS queue and the USB devices. Only `choose_device`
//! changes anything.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueReport {
    /// Output of lpoptions, empty when the queue does not exist.
    options: String,
    waiting_jobs: usize,
    /// The connected USB devices as listed by ioreg.
    usb_devices: String,
}

/// IPP printer-state of a queue that is neither printing nor stopped.
const IPP_IDLE: &str = "printer-state=3";

fn stdout(program: &str, args: &[&str]) -> String {
    Command::new(program)
        .args(args)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default()
}

fn run(program: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(program).args(args).output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

pub fn report(queue: &str) -> QueueReport {
    QueueReport {
        options: stdout("lpoptions", &["-p", queue]),
        waiting_jobs: stdout("lpstat", &["-o", queue]).lines().count(),
        // The I/O registry is only looked up. Asking CUPS for USB devices would talk
        // to the plotter, which must not happen during a transfer.
        usb_devices: stdout("/usr/sbin/ioreg", &["-rc", "IOUSBHostDevice", "-w0", "-d1"]),
    }
}

/// Lists the URIs of the connected USB printers. Talks to them.
pub fn list_devices(queue: &str) -> Result<Vec<String>, String> {
    require_idle(&report(queue))?;
    let output = run("/usr/sbin/lpinfo", &["-v"])
        .map_err(|e| format!("The USB printers could not be listed. {e}"))?;
    Ok(usb_uris(&output))
}

/// Points the existing queue to a device out of `offered`.
pub fn choose_device(queue: &str, uri: &str, offered: &[String]) -> Result<(), String> {
    if !offered.iter().any(|o| o == uri) {
        return Err("This device is not in the list. Refresh it and choose again.".into());
    }
    require_idle(&report(queue))?;
    run("/usr/sbin/lpadmin", &["-p", queue, "-v", uri])
        .map(|_| ())
        .map_err(|e| format!("The print queue could not be changed. {e}"))
}

/// Refuses while a job could be transferred, or start on the newly chosen device.
fn require_idle(report: &QueueReport) -> Result<(), String> {
    let idle = report.options.split_whitespace().any(|o| o == IPP_IDLE);
    if idle && report.waiting_jobs == 0 {
        return Ok(());
    }
    Err("The print queue is not idle. Finish or cancel its jobs in Print Center first.".into())
}

fn usb_uris(lpinfo: &str) -> Vec<String> {
    lpinfo
        .lines()
        .filter_map(|line| line.strip_prefix("direct "))
        .filter(|uri| uri.starts_with("usb://"))
        .map(str::to_owned)
        .collect()
}

pub fn open_print_center() -> Result<(), String> {
    let status = Command::new("/usr/bin/open").args(["-b", "com.apple.printcenter"]).status();
    match status {
        Ok(status) if status.success() => Ok(()),
        _ => Err("Print Center could not be opened.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLOTTER: &str = "usb://wch.cn/USB2.0%20To%20Serial%20Port?serial=WCH454545TS2";

    #[test]
    fn lists_only_usb_printers() {
        let lpinfo = format!("network ipp\ndirect {PLOTTER}\nserial serial:/dev/cu.x\ndirect hp\n");
        assert_eq!(usb_uris(&lpinfo), [PLOTTER]);
        assert!(usb_uris("").is_empty());
    }

    #[test]
    fn changes_nothing_unless_the_queue_is_idle() {
        let idle = |state: &str, waiting_jobs| {
            let options = format!("copies=1 {state} printer-state-reasons=none");
            require_idle(&QueueReport { options, waiting_jobs, usb_devices: String::new() }).is_ok()
        };
        assert!(idle("printer-state=3", 0));
        assert!(!idle("printer-state=3", 1), "a job is waiting");
        assert!(!idle("printer-state=4", 0), "a job is being transferred");
        assert!(!idle("printer-state=5", 0), "the queue is stopped");
        assert!(!idle("", 0), "there is no queue");
    }

    #[test]
    fn refuses_a_device_that_was_not_offered() {
        // The queue does not exist either, so nothing could be changed.
        let error = choose_device("no-such-queue", "file:///tmp/x", &[PLOTTER.to_owned()]);
        assert!(error.unwrap_err().contains("not in the list"));
    }
}
