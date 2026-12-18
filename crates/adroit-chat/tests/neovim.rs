//! Prompts written in a real Neovim, `nvim --embed`, as the page asks for
//! them, with the user's configuration kept out: every XDG directory points
//! into a folder of the test's own.
#![cfg(feature = "neovim")]

use std::path::Path;
use std::time::Duration;

use adroit_chat::neovim::{Editors, Mode, Notice, Options, Request, State};
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio::time::timeout;

/// Editors whose Neovim reads no configuration but what a test writes under
/// `home`.
fn editors(home: &Path) -> (Editors, mpsc::UnboundedReceiver<Notice>) {
    let mut options = Options::default();
    for kind in [
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_STATE_HOME",
        "XDG_CACHE_HOME",
    ] {
        options
            .env
            .push((kind.into(), home.join(kind).into_os_string()));
    }
    Editors::new(options)
}

/// Writes `init.lua` where Neovim, under the default `NVIM_APPNAME`, reads
/// the user's configuration.
fn configure(home: &Path, init: &str) {
    let config = home.join("XDG_CONFIG_HOME/adroit-chat-prompt");
    std::fs::create_dir_all(&config).unwrap();
    std::fs::write(config.join("init.lua"), init).unwrap();
}

async fn ask(editors: &Editors, request: Value) -> Value {
    let request = Request::parse(request).unwrap();
    editors.ask(request).await.unwrap()
}

async fn open(editors: &Editors, text: &str) {
    ask(
        editors,
        json!({ "op": "open", "editor": "e1", "text": text, "columns": 40, "rows": 5 }),
    )
    .await;
}

/// What the editors tell until one passes `wanted`.
async fn until(
    notices: &mut mpsc::UnboundedReceiver<Notice>,
    wanted: impl Fn(&Notice) -> bool,
) -> Notice {
    timeout(Duration::from_secs(10), async {
        loop {
            let one = notices.recv().await.expect("the editors run");
            if wanted(&one) {
                return one;
            }
        }
    })
    .await
    .expect("told in time")
}

fn drawn(notice: &Notice) -> Vec<String> {
    match notice {
        Notice::Draw { frame, .. } => frame.lines.iter().map(|line| line.text.clone()).collect(),
        _ => Vec::new(),
    }
}

fn changed(notice: &Notice) -> Option<&State> {
    match notice {
        Notice::Changed { state, .. } => Some(state),
        _ => None,
    }
}

/// The next `changed` notice that says `text`, with its caret.
async fn changed_to(notices: &mut mpsc::UnboundedReceiver<Notice>, text: &str) -> State {
    let notice = until(notices, |one| {
        changed(one).is_some_and(|state| state.text == text)
    })
    .await;
    changed(&notice).cloned().unwrap()
}

/// The next `changed` notice with its caret at `caret`.
async fn caret_at(notices: &mut mpsc::UnboundedReceiver<Notice>, caret: usize) -> State {
    let notice = until(notices, |one| {
        changed(one).is_some_and(|state| state.caret == caret)
    })
    .await;
    changed(&notice).cloned().unwrap()
}

#[tokio::test]
async fn an_editor_holds_its_draft_and_draws_what_is_typed() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "Fix it").await;
    until(&mut notices, |one| drawn(one) == ["Fix it"]).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": " now<CR>please" }),
    )
    .await;

    let drawn_now = until(&mut notices, |one| drawn(one) == ["Fix it now", "please"]).await;
    assert_eq!(drawn_now.editor(), "e1");
    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(answer, json!({ "text": "Fix it now\nplease" }));
}

#[tokio::test]
async fn wide_characters_are_drawn_on_the_cells_neovim_gives_them() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日x😀").await;

    let notice = until(&mut notices, |one| match one {
        Notice::Draw { frame, .. } => frame.lines.first().is_some_and(|line| line.text == "日x😀"),
        _ => false,
    })
    .await;

    let Notice::Draw { frame, .. } = notice else {
        unreachable!()
    };
    assert_eq!(frame.lines[0].cells, ["日", "", "x", "😀", ""]);
    assert_eq!(frame.cursor.map(|at| at.column), Some(5));
}

#[tokio::test]
async fn an_editor_opens_inserting_at_the_end_of_its_draft() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "Fix it").await;

    let state = until(&mut notices, |one| {
        changed(one).is_some_and(|state| state.inserting)
    })
    .await;

    assert_eq!(
        changed(&state),
        Some(&State {
            text: "Fix it".into(),
            caret: 6,
            anchor: 6,
            inserting: true,
        })
    );
}

#[tokio::test]
async fn a_draft_of_several_lines_opens_inserting_at_its_end() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "ab\ncd").await;

    let state = until(&mut notices, |one| {
        changed(one).is_some_and(|state| state.inserting)
    })
    .await;

    assert_eq!(changed(&state).map(|state| state.caret), Some(5));
}

#[tokio::test]
async fn an_editor_opens_with_its_caret_where_the_page_puts_it() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    ask(
        &editors,
        json!({ "op": "open", "editor": "e1", "text": "日本😀語", "caret": 2, "columns": 40, "rows": 5 }),
    )
    .await;
    until(&mut notices, |one| {
        changed(one).is_some_and(|state| state.inserting && state.caret == 2)
    })
    .await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "x" }),
    )
    .await;

    assert_eq!(changed_to(&mut notices, "日本x😀語").await.caret, 3);
}

#[tokio::test]
async fn the_caret_is_told_in_utf16_code_units_as_the_page_counts() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日本😀x").await;
    caret_at(&mut notices, 5).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Left>" }),
    )
    .await;
    caret_at(&mut notices, 4).await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Left>" }),
    )
    .await;

    let state = caret_at(&mut notices, 2).await;
    assert_eq!(state.text, "日本😀x");
    assert!(state.inserting);
}

#[tokio::test]
async fn leaving_insert_mode_is_told_as_not_inserting() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "ab").await;
    caret_at(&mut notices, 2).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>" }),
    )
    .await;

    let state = until(&mut notices, |one| {
        changed(one).is_some_and(|state| !state.inserting)
    })
    .await;
    assert_eq!(changed(&state).unwrap().text, "ab");
}

#[tokio::test]
async fn the_same_text_and_caret_are_not_told_twice_in_a_row() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "ab").await;
    caret_at(&mut notices, 2).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "c" }),
    )
    .await;
    ask(
        &editors,
        json!({ "op": "set", "editor": "e1", "text": "abc" }),
    )
    .await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "d" }),
    )
    .await;

    let told = timeout(Duration::from_secs(10), async {
        let mut told = Vec::new();
        while told.last().is_none_or(|state: &State| state.text != "abcd") {
            let notice = notices.recv().await.expect("the editors run");
            told.extend(changed(&notice).cloned());
        }
        told
    })
    .await
    .expect("told in time");
    assert_eq!(
        told.iter().filter(|state| state.text == "abc").count(),
        1,
        "{told:?}"
    );
    assert!(told.windows(2).all(|pair| pair[0] != pair[1]), "{told:?}");
}

#[tokio::test]
async fn setting_the_text_puts_the_caret_where_the_page_says() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "").await;
    until(&mut notices, |one| {
        changed(one).is_some_and(|state| state.inserting)
    })
    .await;

    ask(
        &editors,
        json!({ "op": "set", "editor": "e1", "text": "a😀b", "caret": 3 }),
    )
    .await;
    assert_eq!(changed_to(&mut notices, "a😀b").await.caret, 3);
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "X" }),
    )
    .await;

    assert_eq!(changed_to(&mut notices, "a😀Xb").await.caret, 4);
}

#[tokio::test]
async fn setting_the_text_without_a_caret_puts_it_at_the_end() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "old").await;
    caret_at(&mut notices, 3).await;

    ask(&editors, json!({ "op": "set", "editor": "e1", "text": "" })).await;

    let state = changed_to(&mut notices, "").await;
    assert_eq!(state.caret, 0);
    until(&mut notices, |one| drawn(one) == [""]).await;
}

#[tokio::test]
async fn replacing_a_range_puts_the_caret_after_the_new_text_and_keeps_inserting() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日本 @fo now").await;
    caret_at(&mut notices, 10).await;

    ask(
        &editors,
        json!({ "op": "replace", "editor": "e1", "from": 3, "to": 6, "text": "@foo.ts" }),
    )
    .await;
    let state = changed_to(&mut notices, "日本 @foo.ts now").await;
    assert_eq!(state.caret, 10);
    assert!(state.inserting);
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "X" }),
    )
    .await;

    changed_to(&mut notices, "日本 @foo.tsX now").await;
}

#[tokio::test]
async fn marks_draw_their_ranges_in_the_token_highlight_the_user_may_change() {
    let home = tempfile::tempdir().unwrap();
    configure(
        home.path(),
        "vim.api.nvim_set_hl(0, 'AdroitChatToken', { fg = '#ff0000' })",
    );
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日本 @fo now").await;
    until(&mut notices, |one| drawn(one) == ["日本 @fo now"]).await;

    ask(
        &editors,
        json!({ "op": "marks", "editor": "e1", "ranges": [{ "from": 3, "to": 6 }] }),
    )
    .await;

    // 日 and 本 take two cells each.
    until(&mut notices, |one| match one {
        Notice::Draw { frame, .. } => frame.lines[0]
            .runs
            .iter()
            .any(|run| (run.from, run.to) == (5, 8) && run.style.fg.as_deref() == Some("#ff0000")),
        _ => false,
    })
    .await;
}

#[tokio::test]
async fn new_marks_replace_the_ones_before() {
    let home = tempfile::tempdir().unwrap();
    configure(
        home.path(),
        "vim.api.nvim_set_hl(0, 'AdroitChatToken', { fg = '#ff0000' })",
    );
    let (editors, mut notices) = editors(home.path());
    open(&editors, "@a @b").await;
    until(&mut notices, |one| drawn(one) == ["@a @b"]).await;
    ask(
        &editors,
        json!({ "op": "marks", "editor": "e1", "ranges": [{ "from": 0, "to": 2 }] }),
    )
    .await;

    ask(
        &editors,
        json!({ "op": "marks", "editor": "e1", "ranges": [{ "from": 3, "to": 5 }] }),
    )
    .await;

    until(&mut notices, |one| match one {
        Notice::Draw { frame, .. } => {
            let red: Vec<_> = frame.lines[0]
                .runs
                .iter()
                .filter(|run| run.style.fg.as_deref() == Some("#ff0000"))
                .map(|run| (run.from, run.to))
                .collect();
            red == [(3, 5)]
        }
        _ => false,
    })
    .await;
}

#[tokio::test]
async fn a_hint_is_drawn_after_the_text_and_never_written_into_it() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "F").await;
    until(&mut notices, |one| drawn(one) == ["F"]).await;

    ask(
        &editors,
        json!({ "op": "hint", "editor": "e1", "text": "ix it" }),
    )
    .await;
    until(&mut notices, |one| drawn(one) == ["Fix it"]).await;
    ask(
        &editors,
        json!({ "op": "hint", "editor": "e1", "text": null }),
    )
    .await;
    until(&mut notices, |one| drawn(one) == ["F"]).await;

    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(answer, json!({ "text": "F" }));
}

#[tokio::test]
async fn closing_answers_the_text_and_the_editor_is_gone() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "draft").await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": " more" }),
    )
    .await;
    changed_to(&mut notices, "draft more").await;

    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;

    assert_eq!(answer, json!({ "text": "draft more" }));
    let after = Request::parse(json!({ "op": "keys", "editor": "e1", "keys": "x" })).unwrap();
    assert!(editors.ask(after).await.is_err());
}

#[tokio::test]
async fn opening_a_name_already_open_closes_the_editor_it_named() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "first").await;
    until(&mut notices, |one| drawn(one) == ["first"]).await;

    open(&editors, "second").await;

    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(answer, json!({ "text": "second" }));
    let after = Request::parse(json!({ "op": "close", "editor": "e1" })).unwrap();
    assert!(editors.ask(after).await.is_err());
}

#[tokio::test]
async fn editors_under_different_names_are_told_apart() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "one").await;
    ask(
        &editors,
        json!({ "op": "open", "editor": "e2", "text": "two", "columns": 40, "rows": 5 }),
    )
    .await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e2", "keys": "!" }),
    )
    .await;

    let told = until(&mut notices, |one| {
        changed(one).is_some_and(|state| state.text == "two!")
    })
    .await;
    assert_eq!(told.editor(), "e2");
    let first = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(first, json!({ "text": "one" }));
}

#[tokio::test]
async fn a_long_paste_is_put_in_whole_as_text_not_as_keys() {
    let home = tempfile::tempdir().unwrap();
    let (editors, _notices) = editors(home.path());
    open(&editors, "").await;
    let long = format!("<Esc>{}", "x".repeat(20_000));

    ask(
        &editors,
        json!({ "op": "paste", "editor": "e1", "text": long }),
    )
    .await;

    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(answer, json!({ "text": long }));
}

#[tokio::test]
async fn keys_over_4096_bytes_are_refused_none_of_them_typed() {
    let home = tempfile::tempdir().unwrap();
    let (editors, _notices) = editors(home.path());
    open(&editors, "").await;

    let many =
        Request::parse(json!({ "op": "keys", "editor": "e1", "keys": "x".repeat(4097) })).unwrap();
    assert!(editors.ask(many).await.is_err());
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "x".repeat(4096) }),
    )
    .await;

    let answer = ask(&editors, json!({ "op": "close", "editor": "e1" })).await;
    assert_eq!(answer, json!({ "text": "x".repeat(4096) }));
}

#[tokio::test]
async fn resizing_rewraps_the_text_to_the_new_width() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "aaaa bbbb cccc").await;
    until(&mut notices, |one| drawn(one) == ["aaaa bbbb cccc"]).await;

    // Neovim is never narrower than 12 columns.
    ask(
        &editors,
        json!({ "op": "resize", "editor": "e1", "columns": 12, "rows": 5 }),
    )
    .await;

    until(&mut notices, |one| drawn(one) == ["aaaa bbbb", "cccc"]).await;
}

#[tokio::test]
async fn a_question_neovim_asks_is_drawn_for_the_user_to_answer() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "").await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>:call confirm('Send?', \"&Yes\\n&No\")<CR>" }),
    )
    .await;

    until(&mut notices, |one| match one {
        Notice::Draw { frame, .. } => frame
            .message
            .as_deref()
            .is_some_and(|m| m.contains("Send?")),
        _ => false,
    })
    .await;
}

#[tokio::test]
async fn blank_lines_below_the_cursor_are_drawn_as_part_of_the_text() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    ask(
        &editors,
        json!({ "op": "open", "editor": "e1", "text": "a\n\n\n", "columns": 40, "rows": 8 }),
    )
    .await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>gg" }),
    )
    .await;

    until(&mut notices, |one| match one {
        Notice::Draw { frame, .. } => {
            frame.cursor.is_some_and(|at| at.line == 0)
                && frame.lines.len() == 4
                && frame.mode == Mode::Normal
        }
        _ => false,
    })
    .await;
}

#[tokio::test]
async fn the_user_s_configuration_comes_after_the_defaults() {
    let home = tempfile::tempdir().unwrap();
    configure(home.path(), "vim.g.cmdheight_seen = vim.o.cmdheight");
    let (editors, mut notices) = editors(home.path());
    open(&editors, "").await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<C-r>=g:cmdheight_seen<CR>" }),
    )
    .await;

    changed_to(&mut notices, "0").await;
}

#[tokio::test]
async fn editors_opened_after_new_options_start_as_those_say() {
    let home = tempfile::tempdir().unwrap();
    let config = home.path().join("XDG_CONFIG_HOME/elsewhere");
    std::fs::create_dir_all(&config).unwrap();
    std::fs::write(config.join("init.lua"), "vim.g.app_seen = 'elsewhere'").unwrap();
    let (editors, mut notices) = editors(home.path());
    editors.set_options(Options {
        app_name: "elsewhere".into(),
        env: [
            "XDG_CONFIG_HOME",
            "XDG_DATA_HOME",
            "XDG_STATE_HOME",
            "XDG_CACHE_HOME",
        ]
        .into_iter()
        .map(|kind| (kind.into(), home.path().join(kind).into_os_string()))
        .collect(),
        ..Options::default()
    });
    open(&editors, "").await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<C-r>=g:app_seen<CR>" }),
    )
    .await;

    changed_to(&mut notices, "elsewhere").await;
}

#[tokio::test]
async fn an_editor_whose_program_cannot_start_is_refused() {
    let home = tempfile::tempdir().unwrap();
    let (editors, _notices) = editors(home.path());
    editors.set_options(Options {
        program: home.path().join("no-such-nvim").into_os_string(),
        ..Options::default()
    });

    let request =
        Request::parse(json!({ "op": "open", "editor": "e1", "columns": 40, "rows": 5 })).unwrap();

    assert!(editors.ask(request).await.is_err());
}

#[tokio::test]
async fn the_window_s_background_is_set_before_the_user_s_configuration() {
    let home = tempfile::tempdir().unwrap();
    configure(home.path(), "vim.g.background_seen = vim.o.background");
    let (editors, mut notices) = editors(home.path());
    ask(
        &editors,
        json!({ "op": "open", "editor": "e1", "columns": 40, "rows": 5, "background": "light" }),
    )
    .await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<C-r>=g:background_seen<CR>" }),
    )
    .await;

    changed_to(&mut notices, "light").await;
}

#[tokio::test]
async fn the_page_changes_the_background_as_its_window_does() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    ask(
        &editors,
        json!({ "op": "open", "editor": "e1", "columns": 40, "rows": 5, "background": "dark" }),
    )
    .await;

    ask(
        &editors,
        json!({ "op": "background", "editor": "e1", "background": "light" }),
    )
    .await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<C-r>=&background<CR>" }),
    )
    .await;

    changed_to(&mut notices, "light").await;
}

/// The next `changed` notice with its caret at `caret` and its anchor at
/// `anchor`.
async fn selected(
    notices: &mut mpsc::UnboundedReceiver<Notice>,
    caret: usize,
    anchor: usize,
) -> State {
    let notice = until(notices, |one| {
        changed(one).is_some_and(|state| state.caret == caret && state.anchor == anchor)
    })
    .await;
    changed(&notice).cloned().unwrap()
}

/// Everything told until the editors and every editor they ran are gone.
async fn the_rest(editors: Editors, mut notices: mpsc::UnboundedReceiver<Notice>) -> Vec<Notice> {
    drop(editors);
    timeout(Duration::from_secs(10), async {
        let mut told = Vec::new();
        while let Some(notice) = notices.recv().await {
            told.push(notice);
        }
        told
    })
    .await
    .expect("every editor ends in time")
}

fn is_closed(notice: &Notice) -> bool {
    matches!(notice, Notice::Closed { .. })
}

#[tokio::test]
async fn a_visual_selection_forward_is_told_as_caret_and_anchor_in_utf16() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日本😀語x").await;
    caret_at(&mut notices, 5).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>0vll" }),
    )
    .await;

    // The selection takes in the 😀 under the cursor, two code units.
    let state = selected(&mut notices, 4, 0).await;
    assert!(!state.inserting);
}

#[tokio::test]
async fn a_visual_selection_backward_is_told_as_caret_and_anchor_in_utf16() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "日本😀語x").await;
    caret_at(&mut notices, 5).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>$vhh" }),
    )
    .await;

    // The anchor takes in the x where the selection started.
    selected(&mut notices, 2, 6).await;
}

#[tokio::test]
async fn a_linewise_selection_spans_whole_lines() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "ab\ncd日\nef").await;
    caret_at(&mut notices, 9).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>ggjlVj" }),
    )
    .await;
    selected(&mut notices, 9, 3).await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "kk" }),
    )
    .await;

    selected(&mut notices, 0, 6).await;
}

#[tokio::test]
async fn a_blockwise_selection_is_told_as_no_selection() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "abc\ndef").await;
    caret_at(&mut notices, 7).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>gg0<C-v>jl" }),
    )
    .await;

    let state = caret_at(&mut notices, 5).await;
    assert_eq!(state.anchor, 5);
}

#[tokio::test]
async fn leaving_visual_mode_tells_no_selection() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "abc").await;
    caret_at(&mut notices, 3).await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>0vl" }),
    )
    .await;
    selected(&mut notices, 2, 0).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>" }),
    )
    .await;

    let state = selected(&mut notices, 1, 1).await;
    assert!(!state.inserting);
}

#[tokio::test]
async fn quitting_neovim_tells_closed_once_and_the_editor_is_gone() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "draft").await;
    caret_at(&mut notices, 5).await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>:qa!<CR>" }),
    )
    .await;

    let closed = until(&mut notices, is_closed).await;
    assert_eq!(
        serde_json::to_value(&closed).unwrap(),
        json!({ "notice": "closed", "editor": "e1" })
    );
    let after = Request::parse(json!({ "op": "keys", "editor": "e1", "keys": "x" })).unwrap();
    assert!(editors.ask(after).await.is_err());
    let rest = the_rest(editors, notices).await;
    assert!(!rest.iter().any(is_closed), "{rest:?}");
}

#[tokio::test]
async fn closing_by_request_tells_no_closed() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "draft").await;
    caret_at(&mut notices, 5).await;

    ask(&editors, json!({ "op": "close", "editor": "e1" })).await;

    let rest = the_rest(editors, notices).await;
    assert!(!rest.iter().any(is_closed), "{rest:?}");
}

#[tokio::test]
async fn opening_a_name_already_open_tells_no_closed_for_the_one_it_replaced() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "first").await;
    caret_at(&mut notices, 5).await;

    open(&editors, "second").await;
    changed_to(&mut notices, "second").await;
    ask(&editors, json!({ "op": "close", "editor": "e1" })).await;

    let rest = the_rest(editors, notices).await;
    assert!(!rest.iter().any(is_closed), "{rest:?}");
}

#[tokio::test]
async fn a_hint_with_a_newline_is_drawn_on_one_line() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "F").await;
    until(&mut notices, |one| drawn(one) == ["F"]).await;

    ask(
        &editors,
        json!({ "op": "hint", "editor": "e1", "text": "ix\nit\r\nnow" }),
    )
    .await;

    until(&mut notices, |one| drawn(one) == ["Fix it now"]).await;
}

#[tokio::test]
async fn a_neovim_that_cannot_start_fails_to_open() {
    let (editors, _notices) = Editors::new(Options {
        program: "adroit-chat-no-such-nvim".into(),
        ..Options::default()
    });

    let request = Request::parse(
        json!({ "op": "open", "editor": "e1", "text": "", "columns": 40, "rows": 5 }),
    )
    .unwrap();

    assert!(editors.ask(request).await.is_err());
}

fn message(notice: &Notice) -> Option<&str> {
    match notice {
        Notice::Draw { frame, .. } => frame.message.as_deref(),
        _ => None,
    }
}

#[tokio::test]
async fn lines_put_in_are_not_counted_to_the_user() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "again").await;

    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>yy9p" }),
    )
    .await;
    changed_to(&mut notices, &["again"; 10].join("\n")).await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": ":echo 'done'<CR>" }),
    )
    .await;

    let said = until(&mut notices, |one| message(one).is_some()).await;
    assert_eq!(message(&said), Some("done"));
}

#[tokio::test]
async fn a_message_goes_once_the_page_sets_the_text() {
    let home = tempfile::tempdir().unwrap();
    let (editors, mut notices) = editors(home.path());
    open(&editors, "Fix it").await;
    ask(
        &editors,
        json!({ "op": "keys", "editor": "e1", "keys": "<Esc>:echo 'done'<CR>" }),
    )
    .await;
    until(&mut notices, |one| message(one) == Some("done")).await;

    ask(&editors, json!({ "op": "set", "editor": "e1", "text": "" })).await;

    until(&mut notices, |one| {
        matches!(one, Notice::Draw { .. }) && message(one).is_none() && drawn(one) == [""]
    })
    .await;
}
