//! Builds the app's context, with the window's plugin inlined, and points it
//! at its own pages: the built ones when `just ui` has built them, otherwise
//! a page that says to.

use std::path::Path;

use tauri_build::{Attributes, DefaultPermissionRule, InlinedPlugin};

include!("commands.rs");

fn main() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("set by cargo");
    let manifest = Path::new(&manifest);
    let built = manifest.join("ui/dist");
    let pages = if ["index.html", "start.html"]
        .iter()
        .all(|page| built.join(page).is_file())
    {
        built
    } else {
        manifest.join("ui/missing")
    };
    println!("cargo:rustc-env=ADROIT_CHAT_APP_UI={}", pages.display());
    println!("cargo:rerun-if-changed=ui/dist");
    println!("cargo:rerun-if-changed=ui/missing");
    println!("cargo:rerun-if-changed=commands.rs");
    tauri_build::try_build(
        Attributes::new().plugin(
            "adroit-chat",
            InlinedPlugin::new()
                .commands(COMMANDS)
                .default_permission(DefaultPermissionRule::AllowAllCommands),
        ),
    )
    .expect("the app's context builds");
}
