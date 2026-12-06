//! Whether a session may still be running outside the app, as `claude` or
//! `codex` in a terminal. Nothing tells it for sure: a session whose
//! history changed moments ago is taken to be running.

use std::time::Duration;

use adroit_chat::PastSession;
use jiff::Timestamp;

/// How recently a session's history must have changed for the session to
/// be taken as still running elsewhere.
pub const RECENT: Duration = Duration::from_secs(5 * 60);

/// Whether the session whose history last changed at `updated_at` (RFC
/// 3339) may still be running elsewhere at `now`: it changed within
/// [`RECENT`], or after `now` by another clock. A time not given, or not
/// read, says nothing.
pub fn may_be_running(updated_at: Option<&str>, now: Timestamp) -> bool {
    let Some(at) = updated_at.and_then(|at| at.parse::<Timestamp>().ok()) else {
        return false;
    };
    now.duration_since(at).unsigned_abs() < RECENT || at > now
}

/// Whether the session `id`, as `sessions` lists it, may still be running
/// elsewhere at `now`; a session not listed says nothing.
pub fn listed_may_be_running(sessions: &[PastSession], id: &str, now: Timestamp) -> bool {
    sessions
        .iter()
        .find(|session| session.id == id)
        .is_some_and(|session| may_be_running(session.updated_at.as_deref(), now))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now() -> Timestamp {
        "2026-12-07T12:00:00Z".parse().unwrap()
    }

    #[test]
    fn a_session_that_changed_moments_ago_may_be_running() {
        assert!(may_be_running(Some("2026-12-07T11:59:30Z"), now()));
        assert!(may_be_running(Some("2026-12-07T11:55:01.250Z"), now()));
        assert!(may_be_running(Some("2026-12-07T20:56:00+09:00"), now()));
    }

    #[test]
    fn a_session_that_has_rested_longer_is_taken_as_stopped() {
        assert!(!may_be_running(Some("2026-12-07T11:55:00Z"), now()));
        assert!(!may_be_running(Some("2026-12-06T12:00:00Z"), now()));
    }

    #[test]
    fn a_session_changed_after_now_by_another_clock_may_be_running() {
        assert!(may_be_running(Some("2026-12-07T13:00:00Z"), now()));
    }

    #[test]
    fn a_time_not_given_or_not_read_says_nothing() {
        assert!(!may_be_running(None, now()));
        assert!(!may_be_running(Some("yesterday"), now()));
    }

    #[test]
    fn a_listed_session_is_known_by_its_id() {
        let listed = |id: &str, at: &str| PastSession {
            id: id.into(),
            title: None,
            updated_at: Some(at.into()),
        };
        let sessions = [
            listed("s1", "2026-12-07T11:59:00Z"),
            listed("s2", "2026-12-01T00:00:00Z"),
        ];
        assert!(listed_may_be_running(&sessions, "s1", now()));
        assert!(!listed_may_be_running(&sessions, "s2", now()));
        assert!(!listed_may_be_running(&sessions, "s3", now()));
    }
}
