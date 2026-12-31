mod error;
mod plot;
mod queue;

use error::{Error, ErrorCode};
use plot::BuildResult;
use queue::QueueReport;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Setup {
    /// Contents of the machine's profile.env.
    profile: String,
    /// Where jobs have to be written.
    job_path: String,
    has_vpype: bool,
    has_python: bool,
    /// Installs whatever is missing, to be run in Terminal.
    setup_command: String,
}

fn resources(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().resource_dir().map_err(|e| e.to_string())
}

fn cache_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

fn job_path(app: &AppHandle) -> Result<PathBuf, String> {
    cache_file(app, "job.hpgl")
}

fn shell_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

fn succeeds(script: &str) -> bool {
    Command::new("/bin/bash").args(["-c", script]).output().is_ok_and(|o| o.status.success())
}

#[tauri::command(async)]
fn load_setup(app: AppHandle) -> Result<Setup, Error> {
    let root = resources(&app)?;
    let profile = root.join("devices").join(plot::DEVICE).join("profile.env");
    Ok(Setup {
        profile: fs::read_to_string(&profile)
            .map_err(|e| format!("{}: {e}", profile.display()))?,
        job_path: job_path(&app)?.to_string_lossy().into_owned(),
        // Apps started from Finder do not have ~/.local/bin in PATH, plot adds it.
        has_vpype: succeeds("PATH=\"$HOME/.local/bin:$PATH\" command -v vpype"),
        // /usr/bin/python3 always exists but needs the command line tools to run.
        has_python: succeeds(
            "[ \"$(command -v python3)\" != /usr/bin/python3 ] || xcode-select -p",
        ),
        setup_command: format!("bash {}", shell_quote(&root.join("setup.sh").to_string_lossy())),
    })
}

#[tauri::command(async)]
fn read_svg(path: String) -> Result<String, Error> {
    if !plot::is_svg(Path::new(&path)) {
        return Err(ErrorCode::NotSvg.into());
    }
    let bytes = fs::read(&path).map_err(|e| Error::new(ErrorCode::UnreadableFile, e))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[tauri::command(async)]
fn build_job(app: AppHandle, input: String, options: Vec<String>) -> Result<BuildResult, Error> {
    plot::build(&resources(&app)?, &input, &options, &job_path(&app)?)
}

#[tauri::command(async)]
fn send_job(app: AppHandle, hpgl: String, area_test: bool) -> Result<(), Error> {
    plot::send(&resources(&app)?, &hpgl, area_test, &cache_file(&app, "sent.hpgl")?)
}

#[tauri::command(async)]
fn queue_report(queue: String) -> QueueReport {
    queue::report(&queue)
}

/// The devices listed last. The interface can only choose between these.
#[derive(Default)]
struct OfferedDevices(Mutex<Vec<String>>);

#[tauri::command(async)]
fn list_devices(queue: String, offered: State<OfferedDevices>) -> Result<Vec<String>, Error> {
    let devices = queue::list_devices(&queue)?;
    *offered.0.lock().map_err(|e| e.to_string())? = devices.clone();
    Ok(devices)
}

#[tauri::command(async)]
fn choose_device(
    queue: String,
    uri: String,
    offered: State<OfferedDevices>,
) -> Result<(), Error> {
    queue::choose_device(&queue, &uri, &offered.0.lock().map_err(|e| e.to_string())?)
}

#[tauri::command(async)]
fn open_print_center() -> Result<(), Error> {
    queue::open_print_center()
}

/// Pages the Help menu opens. The interface can only choose between these.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Website {
    Documentation,
    Issues,
    Repository,
}

impl Website {
    fn url(&self) -> &'static str {
        match self {
            Self::Documentation => concat!(env!("CARGO_PKG_REPOSITORY"), "#readme"),
            Self::Issues => concat!(env!("CARGO_PKG_REPOSITORY"), "/issues"),
            Self::Repository => env!("CARGO_PKG_REPOSITORY"),
        }
    }
}

#[tauri::command(async)]
fn open_website(page: Website) -> Result<(), String> {
    match Command::new("/usr/bin/open").arg(page.url()).status() {
        Ok(status) if status.success() => Ok(()),
        _ => Err(format!("{} could not be opened.", page.url())),
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(OfferedDevices::default())
        .invoke_handler(tauri::generate_handler![
            load_setup,
            read_svg,
            build_job,
            send_job,
            queue_report,
            list_devices,
            choose_device,
            open_print_center,
            open_website
        ])
        .run(tauri::generate_context!())
        .expect("could not start the app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_paths_for_the_shell() {
        let path = "/Applications/Bob's Apps/$HOME/setup.sh";
        let output = Command::new("/bin/bash")
            .args(["-c", &format!("printf %s {}", shell_quote(path))])
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&output.stdout), path);
    }
}
