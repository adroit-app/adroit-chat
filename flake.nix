{
  description = "A chat window for any coding agent that speaks the Agent Client Protocol";

  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.xz";
  };

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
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
        in
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.bun
              # Storybook and Vitest run their CLIs on Node.
              pkgs.nodejs
              pkgs.just
              pkgs.nixfmt
            ];
            # Playwright drives the Chromium built here rather than one it
            # downloads, so the npm `playwright` must be the driver's version;
            # `just playwright-pin` fails when the two drift apart.
            PLAYWRIGHT_BROWSERS_PATH = browsers;
            PLAYWRIGHT_DRIVER_VERSION = pkgs.playwright-driver.version;
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
            PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
          };
        }
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
