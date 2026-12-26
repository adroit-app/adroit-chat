{
  description = "A chat window for any coding agent that speaks the Agent Client Protocol";

  nixConfig = {
    extra-substituters = [ "https://adroit-chat.cachix.org" ];
    extra-trusted-public-keys = [
      "adroit-chat.cachix.org-1:lDwXTqEolkrrwFF3iPc7oqxXb/iASN9R8LBGqN5K00s="
    ];
  };

  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.xz";
    rust-overlay = {
      url = "git+https://github.com/oxalica/rust-overlay?shallow=1";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    { nixpkgs, rust-overlay, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems =
        f:
        nixpkgs.lib.genAttrs systems (
          system:
          f (
            import nixpkgs {
              inherit system;
              overlays = [ (import rust-overlay) ];
            }
          )
        );
    in
    {
      devShells = forAllSystems (
        pkgs:
        let
          # Only Chromium: the visual tests run in it alone.
          browsers = pkgs.playwright-driver.browsers.override {
            withFirefox = false;
            withWebkit = false;
            withFfmpeg = false;
          };
          rust = pkgs.rust-bin.fromRustupToolchainFile ./rust-toolchain.toml;
          # Claude Code is unfree; nothing else in the shells is.
          agentPkgs = import nixpkgs {
            inherit (pkgs.stdenv.hostPlatform) system;
            config.allowUnfreePredicate = pkg: nixpkgs.lib.getName pkg == "claude-code";
          };
        in
        rec {
          # Cross-link Darwin code on Linux; the SDK is a build input only.
          cross = pkgs.mkShell {
            packages = [
              # Without rust-src: with it, rustc writes the standard library's
              # own paths, in /nix/store, into what it builds.
              (rust.override {
                extensions = [ ];
                targets = [ "aarch64-apple-darwin" ];
              })
              pkgs.cargo-zigbuild
              pkgs.just
              pkgs.bun
            ];
            MACOSX_DEPLOYMENT_TARGET = "11.0";
            SDKROOT = pkgs.runCommand "macos-sdk-26.1" { } ''
              mkdir -p "$out"
              tar -xJf ${
                pkgs.fetchurl {
                  url = "https://github.com/joseluisq/macosx-sdks/releases/download/26.1/MacOSX26.1.sdk.tar.xz";
                  sha256 = "beee7212d265a6d2867d0236cc069314b38d5fb3486a6515734e76fa210c784c";
                }
              } -C "$out" --strip-components=1
            '';
          };
          default = pkgs.mkShell (
            {
              packages = [
                pkgs.bun
                pkgs.just
                pkgs.nixfmt
                # `just workflows`: the workflow files' lint and audit.
                pkgs.actionlint
                pkgs.zizmor
                # `cargo test -p adroit-chat --features neovim`: the prompt's editor.
                pkgs.neovim
                # The Tauri app and the library it embeds the Chat with.
                rust
              ]
              ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isDarwin [ pkgs.libiconv ]
              # The webview and the libraries Tauri links against on Linux.
              ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
                pkgs.pkg-config
                pkgs.webkitgtk_4_1
                pkgs.gtk3
                pkgs.libsoup_3
                pkgs.librsvg
                pkgs.openssl
                pkgs.glib-networking
              ];
              # Playwright drives the Chromium built here rather than one it
              # downloads, so the npm `playwright` must be the driver's version;
              # `just playwright-pin` fails when the two drift apart.
              PLAYWRIGHT_BROWSERS_PATH = browsers;
              PLAYWRIGHT_DRIVER_VERSION = pkgs.playwright-driver.version;
              PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
              PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
            }
            # Chromium aborts on Linux when fontconfig finds no configuration,
            # as on a bare VM image. DejaVu is added on top of the system's own
            # configuration and fonts, which this file still includes.
            // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
              FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
            }
          );
          # The default shell with npm, for the release to publish the npm
          # packages: `bun publish` records no provenance and does not take a
          # token through trusted publishing, which npm does from 11.5.1.
          publish = default.overrideAttrs (old: {
            nativeBuildInputs = old.nativeBuildInputs ++ [ pkgs.nodejs ];
          });
          # The default shell with the agents the window runs, at the versions
          # nixpkgs carries, to try them with `just run`. Kept out of the
          # default shell: CI never runs an agent, and these are large. Each
          # agent still needs the user's own sign-in.
          agents = default.overrideAttrs (old: {
            nativeBuildInputs = old.nativeBuildInputs ++ [
              agentPkgs.claude-code
              agentPkgs.codex
              agentPkgs.gemini-cli
              agentPkgs.opencode
              agentPkgs.goose-cli
              agentPkgs.qwen-code
              agentPkgs.pi-coding-agent
            ];
          });
        }
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
