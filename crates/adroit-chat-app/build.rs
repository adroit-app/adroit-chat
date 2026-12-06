//! Builds the app's context, and points it at its own pages: the built ones
//! when `just ui` has built them, otherwise a page that says to.

use std::path::Path;

fn main() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("set by cargo");
    let manifest = Path::new(&manifest);
    let built = manifest.join("ui/dist");
    let pages = if built.join("start.html").is_file() {
        built
    } else {
        manifest.join("ui/missing")
    };
    println!("cargo:rustc-env=ADROIT_CHAT_APP_UI={}", pages.display());
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=ui/missing");
    tauri_build::build();
}
