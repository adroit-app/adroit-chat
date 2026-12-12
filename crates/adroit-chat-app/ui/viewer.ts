// A window showing one image the user clicked in the Chat: the image the
// plugin keeps under the window's number, zoomed and panned in the viewer,
// copied and shared through the system.
import "@adroit-app/chat-ui";
import type { OpenImage } from "@adroit-app/chat-core";
import { systemImageActions } from "@adroit-app/chat-core/host";
import { pluginTransport } from "@adroit-app/chat-tauri";
import { invoke } from "@tauri-apps/api/core";

async function main(): Promise<void> {
  const id = Number(new URLSearchParams(location.search).get("id"));
  const image = await invoke<OpenImage | null>("plugin:adroit-chat|image", { id });
  const viewer = document.createElement("adroit-image-viewer");
  viewer.style.height = "100%";
  viewer.image = image;
  viewer.actions = await systemImageActions(pluginTransport());
  document.body.append(viewer);
  viewer.focus();
}

void main();
