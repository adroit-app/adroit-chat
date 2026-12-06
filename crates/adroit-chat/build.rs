//! Builds the plugin's permissions, and points the crate at the Chat's page:
//! the built one when `just ui` has built it, otherwise a page that says to.

use std::path::Path;

const COMMANDS: &[&str] = &[
    "session",
    "connect",
    "prompt",
    "cancel",
    "queue_remove",
    "answer",
    "authenticate",
    "sign_in_terminal",
    "complete_path",
    "open_location",
    "existing_files",
    "find_files",
    "open_link",
    "pick_images",
    "open_image",
    "image",
    "image_actions",
    "image_open",
    "image_reveal",
    "image_share",
    "copy_image",
    "copy_text",
    "set_title",
    "set_config_option",
];

fn main() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("set by cargo");
    let manifest = Path::new(&manifest);
    let built = manifest.join("ui/dist");
    let page = if built.join("index.html").is_file() {
        built
    } else {
        manifest.join("ui/missing")
    };
    println!("cargo:rustc-env=ADROIT_CHAT_UI={}", page.display());
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=ui/missing");
    tauri_plugin::Builder::new(COMMANDS).build();
}
