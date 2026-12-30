//! Collects the state of the CUPS queue and the USB connection. Read-only.

use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueReport {
    /// Output of lpoptions, empty when the queue does not exist.
    options: String,
    waiting_jobs: usize,
    connected: bool,
}

fn stdout(program: &str, args: &[&str]) -> String {
    Command::new(program)
        .args(args)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default()
}

pub fn report(queue: &str, vendor_id: u32, product_id: u32) -> QueueReport {
    // The I/O registry is only looked up. Asking CUPS for USB devices would talk
    // to the plotter, which must not happen during a transfer.
    let registry = stdout("/usr/sbin/ioreg", &["-rc", "IOUSBHostDevice", "-w0", "-d1"]);
    QueueReport {
        options: stdout("lpoptions", &["-p", queue]),
        waiting_jobs: stdout("lpstat", &["-o", queue]).lines().count(),
        connected: lists_device(&registry, vendor_id, product_id),
    }
}

fn lists_device(registry: &str, vendor_id: u32, product_id: u32) -> bool {
    let vendor = format!("\"idVendor\" = {vendor_id}");
    let product = format!("\"idProduct\" = {product_id}");
    registry.split("+-o ").any(|device| {
        let has = |entry: &str| device.lines().any(|line| line.trim_matches(['|', ' ']) == entry);
        has(&vendor) && has(&product)
    })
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

    const REGISTRY: &str = "\
+-o USB2.0 To Serial Port@01100000  <class IOUSBHostDevice, id 0x1>
    {
      \"idProduct\" = 22352
      \"idVendor\" = 6790
    }

+-o Keyboard@01200000  <class IOUSBHostDevice, id 0x2>
    {
      \"idProduct\" = 100
      \"idVendor\" = 1452
    }
";

    #[test]
    fn finds_the_plotter_by_both_ids() {
        assert!(lists_device(REGISTRY, 0x1A86, 0x5750));
        assert!(!lists_device(REGISTRY, 0x1A86, 100), "ids of different devices were mixed");
        assert!(!lists_device(REGISTRY, 0x1A86, 2235), "matched part of a number");
        assert!(!lists_device("", 0x1A86, 0x5750));
    }
}
