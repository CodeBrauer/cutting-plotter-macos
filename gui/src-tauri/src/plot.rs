//! Runs the bundled ./plot. Only `send` submits a job, building never does.

use crate::error::{Error, ErrorCode};
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::process::Command;

// TODO: offer a choice once devices/ holds more than one machine.
pub const DEVICE: &str = "vevor-sk720l";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResult {
    pub exit_code: i32,
    /// The finished job, missing when the build failed.
    pub hpgl: Option<String>,
    /// What plot reported on stderr.
    pub message: String,
}

pub fn build(
    root: &Path,
    input: &str,
    options: &[String],
    job: &Path,
) -> Result<BuildResult, Error> {
    // plot sends whatever it builds unless -o is given, so insist on it here
    // no matter what the frontend asked for.
    let job_name = job.to_string_lossy();
    if !options.windows(2).any(|o| o[0] == "-o" && o[1] == job_name) {
        return Err("Refusing to run plot without an output file.".to_owned().into());
    }
    if !is_svg(Path::new(input)) {
        return Err(ErrorCode::NotSvg.into());
    }

    // A failed build must not leave the previous job behind.
    if job.exists() {
        fs::remove_file(job).map_err(|e| e.to_string())?;
    }
    let output = Command::new("/bin/bash")
        .arg(root.join("plot"))
        .args(["-d", DEVICE])
        .args(options)
        .arg(input)
        .output()
        .map_err(|e| format!("Could not run plot: {e}"))?;

    Ok(BuildResult {
        exit_code: output.status.code().unwrap_or(-1),
        hpgl: fs::read_to_string(job).ok(),
        message: String::from_utf8_lossy(&output.stderr).trim().to_owned(),
    })
}

/// Sends finished HPGL and returns what plot reported. plot checks the width
/// and the queue again before it submits anything.
pub fn send(root: &Path, hpgl: &str, area_test: bool, copy: &Path) -> Result<(), Error> {
    // A copy of its own, so a rebuild cannot change the job while it is sent.
    fs::write(copy, hpgl).map_err(|e| e.to_string())?;
    submit(&mut send_command(root, area_test, copy))
}

fn send_command(root: &Path, area_test: bool, job: &Path) -> Command {
    let mut command = Command::new("/bin/bash");
    command
        .arg(root.join("plot"))
        .args(["-d", DEVICE])
        .args(area_test.then_some("-a"))
        .arg(job);
    command
}

fn submit(command: &mut Command) -> Result<(), Error> {
    let output = command.output().map_err(|e| format!("Could not run plot: {e}"))?;
    if output.status.success() {
        return Ok(());
    }
    Err(Error::new(ErrorCode::Plot, String::from_utf8_lossy(&output.stderr).trim()))
}

pub fn is_svg(path: &Path) -> bool {
    path.is_absolute() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("svg"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn root() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap()
    }

    fn job(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("plot-test-{}-{name}.hpgl", std::process::id()))
    }

    fn run(name: &str, extra: &[&str]) -> BuildResult {
        let job = job(name);
        let mut options =
            vec!["-O".to_owned(), "-o".to_owned(), job.to_string_lossy().into_owned()];
        options.extend(extra.iter().map(|o| o.to_string()));
        let input = root().join("tests/mirror-test-f.svg");
        let result = build(&root(), &input.to_string_lossy(), &options, &job).unwrap();
        let _ = fs::remove_file(job);
        result
    }

    #[test]
    fn builds_the_same_job_as_the_cli() {
        let result = run("default", &[]);
        let fixture = fs::read_to_string(root().join("tests/fixtures/f-default.hpgl")).unwrap();
        assert_eq!(result.exit_code, 0, "{}", result.message);
        assert_eq!(result.hpgl, Some(fixture));
    }

    #[test]
    fn returns_a_job_that_is_too_wide() {
        let result = run("wide", &["-w", "700"]);
        assert_eq!(result.exit_code, 3);
        assert!(result.hpgl.is_some());
    }

    #[test]
    fn a_failed_build_leaves_no_job_behind() {
        fs::write(job("failed"), "IN;").unwrap();
        let result = run("failed", &["-f", "0"]);
        assert_eq!(result.exit_code, 2);
        assert!(result.hpgl.is_none(), "stale job returned");
        assert!(!result.message.is_empty());
    }

    #[test]
    fn refuses_to_run_without_the_output_option() {
        for options in [vec![], vec!["-o".to_owned(), "elsewhere.hpgl".to_owned()]] {
            let error = build(&root(), "/x.svg", &options, &job("none")).unwrap_err();
            assert!(error.detail.contains("Refusing"));
        }
    }

    /// Sends with stand-ins for the CUPS commands, so no test can reach a plotter.
    /// Returns what lp was given.
    fn send_to_stub(name: &str, hpgl: &str, area_test: bool) -> (Result<(), Error>, Option<String>) {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("plot-stub-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let sent = dir.join("sent.hpgl");
        for (command, script) in [
            ("lp", "for file; do :; done; cp \"$file\" \"$SENT\"; echo request id is stub-1"),
            ("lpoptions", "echo printer-state=3"),
            ("lpstat", ""),
        ] {
            let path = dir.join(command);
            fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let job = dir.join("job.hpgl");
        fs::write(&job, hpgl).unwrap();
        let path = format!("{}:{}", dir.display(), std::env::var("PATH").unwrap());
        let result =
            submit(send_command(&root(), area_test, &job).env("PATH", path).env("SENT", &sent));
        let received = fs::read_to_string(&sent).ok();
        fs::remove_dir_all(&dir).unwrap();
        (result, received)
    }

    #[test]
    fn sends_the_job_unchanged() {
        let hpgl = "IN;PU0,0;PD100,200;PU;";
        assert_eq!(send_to_stub("job", hpgl, false), (Ok(()), Some(hpgl.to_owned())));
    }

    #[test]
    fn the_area_test_never_lowers_the_blade() {
        let (result, received) = send_to_stub("area", "IN;PU0,0;PD100,200;PU;", true);
        let received = received.unwrap();
        assert_eq!(result, Ok(()));
        assert!(received.contains("PU100,200;") && !received.contains("PD"), "{received}");
    }

    #[test]
    fn refuses_to_send_a_job_that_is_too_wide() {
        let (result, received) = send_to_stub("wide", "IN;PU0,0;PD100,99999;PU;", false);
        let error = result.unwrap_err();
        assert_eq!(error.code, ErrorCode::Plot);
        assert!(error.detail.contains("ABORTED"), "{}", error.detail);
        assert_eq!(received, None);
    }

    #[test]
    fn accepts_only_absolute_svg_paths() {
        assert!(is_svg(Path::new("/a/b.SVG")));
        assert!(!is_svg(Path::new("/a/b.hpgl")));
        assert!(!is_svg(Path::new("b.svg")));
    }
}
