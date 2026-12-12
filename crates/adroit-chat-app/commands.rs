/// The commands of the window's plugin, `adroit-chat`, which its default
/// permission lets the window's pages call: the session's, the image
/// viewer's, and the host requests `adroit_chat::host` serves.
const COMMANDS: &[&str] = &[
    "session",
    "connect",
    "prompt",
    "cancel",
    "queue_remove",
    "answer",
    "authenticate",
    "sign_in_terminal",
    "set_title",
    "set_config_option",
    "open_image",
    "image",
    "complete_path",
    "existing_files",
    "find_files",
    "open_location",
    "open_link",
    "image_open",
    "image_reveal",
    "pick_images",
    "image_actions",
    "image_share",
    "copy_image",
    "copy_text",
];
