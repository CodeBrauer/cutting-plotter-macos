//! Errors for the interface, which translates the code and shows the detail as it is.

use serde::Serialize;

/// Matches BackendError in backend.ts.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    NotSvg,
    UnreadableFile,
    /// The detail is what plot reported.
    Plot,
    DevicesNotListed,
    DeviceNotOffered,
    QueueNotChanged,
    QueueNotIdle,
    PrintCenter,
    Unexpected,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Error {
    pub code: ErrorCode,
    /// Not translated, empty if the code says it all.
    pub detail: String,
}

impl Error {
    pub fn new(code: ErrorCode, detail: impl ToString) -> Self {
        Self { code, detail: detail.to_string() }
    }
}

impl From<ErrorCode> for Error {
    fn from(code: ErrorCode) -> Self {
        Self::new(code, "")
    }
}

impl From<String> for Error {
    fn from(detail: String) -> Self {
        Self::new(ErrorCode::Unexpected, detail)
    }
}
