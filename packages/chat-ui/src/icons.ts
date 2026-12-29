import alertCircle from "@tabler/icons/outline/alert-circle.svg?raw";
import alertTriangle from "@tabler/icons/outline/alert-triangle.svg?raw";
import appWindow from "@tabler/icons/outline/app-window.svg?raw";
import arrowBarToDown from "@tabler/icons/outline/arrow-bar-to-down.svg?raw";
import arrowLeft from "@tabler/icons/outline/arrow-left.svg?raw";
import arrowRight from "@tabler/icons/outline/arrow-right.svg?raw";
import arrowUpRight from "@tabler/icons/outline/arrow-up-right.svg?raw";
import arrowUp from "@tabler/icons/outline/arrow-up.svg?raw";
import arrowsRightLeft from "@tabler/icons/outline/arrows-right-left.svg?raw";
import ban from "@tabler/icons/outline/ban.svg?raw";
import bell from "@tabler/icons/outline/bell.svg?raw";
import brain from "@tabler/icons/outline/brain.svg?raw";
import check from "@tabler/icons/outline/check.svg?raw";
import circle from "@tabler/icons/outline/circle.svg?raw";
import clock from "@tabler/icons/outline/clock.svg?raw";
import chevronDown from "@tabler/icons/outline/chevron-down.svg?raw";
import chevronLeft from "@tabler/icons/outline/chevron-left.svg?raw";
import chevronRight from "@tabler/icons/outline/chevron-right.svg?raw";
import code from "@tabler/icons/outline/code.svg?raw";
import copy from "@tabler/icons/outline/copy.svg?raw";
import file from "@tabler/icons/outline/file.svg?raw";
import folder from "@tabler/icons/outline/folder.svg?raw";
import textWrap from "@tabler/icons/outline/text-wrap.svg?raw";
import arrowsHorizontal from "@tabler/icons/outline/arrows-horizontal.svg?raw";
import slash from "@tabler/icons/outline/slash.svg?raw";
import sparkles from "@tabler/icons/outline/sparkles.svg?raw";
import filePencil from "@tabler/icons/outline/file-pencil.svg?raw";
import fold from "@tabler/icons/outline/fold.svg?raw";
import helpCircle from "@tabler/icons/outline/help-circle.svg?raw";
import hourglass from "@tabler/icons/outline/hourglass.svg?raw";
import infoCircle from "@tabler/icons/outline/info-circle.svg?raw";
import lock from "@tabler/icons/outline/lock.svg?raw";
import listCheck from "@tabler/icons/outline/list-check.svg?raw";
import loader from "@tabler/icons/outline/loader-2.svg?raw";
import messageUp from "@tabler/icons/outline/message-up.svg?raw";
import notes from "@tabler/icons/outline/notes.svg?raw";
import photo from "@tabler/icons/outline/photo.svg?raw";
import playerPause from "@tabler/icons/outline/player-pause.svg?raw";
import playerStop from "@tabler/icons/outline/player-stop.svg?raw";
import progress from "@tabler/icons/outline/progress.svg?raw";
import refresh from "@tabler/icons/outline/refresh.svg?raw";
import repeat from "@tabler/icons/outline/repeat.svg?raw";
import robot from "@tabler/icons/outline/robot.svg?raw";
import search from "@tabler/icons/outline/search.svg?raw";
import toggleLeft from "@tabler/icons/outline/toggle-left.svg?raw";
import trash from "@tabler/icons/outline/trash.svg?raw";
import usersGroup from "@tabler/icons/outline/users-group.svg?raw";
import worldDownload from "@tabler/icons/outline/world-download.svg?raw";
import terminal from "@tabler/icons/outline/terminal-2.svg?raw";
import x from "@tabler/icons/outline/x.svg?raw";
import externalLink from "@tabler/icons/outline/external-link.svg?raw";
import folderOpen from "@tabler/icons/outline/folder-open.svg?raw";
import link from "@tabler/icons/outline/link.svg?raw";
import dots from "@tabler/icons/outline/dots.svg?raw";
import share from "@tabler/icons/outline/share-2.svg?raw";
import zoomIn from "@tabler/icons/outline/zoom-in.svg?raw";
import zoomOut from "@tabler/icons/outline/zoom-out.svg?raw";
import { html, type TemplateResult } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";

/** Tabler Icons, outline style, as Adroit Desktop draws them. */
const ICONS = {
  alertCircle,
  alertTriangle,
  appWindow,
  arrowBarToDown,
  arrowLeft,
  arrowRight,
  arrowUp,
  arrowUpRight,
  arrowsRightLeft,
  ban,
  bell,
  brain,
  check,
  circle,
  clock,
  chevronDown,
  chevronLeft,
  chevronRight,
  code,
  dots,
  copy,
  file,
  slash,
  sparkles,
  folder,
  textWrap,
  arrowsHorizontal,
  filePencil,
  fold,
  helpCircle,
  hourglass,
  infoCircle,
  lock,
  listCheck,
  loader,
  messageUp,
  notes,
  photo,
  playerPause,
  playerStop,
  progress,
  refresh,
  repeat,
  robot,
  search,
  terminal,
  toggleLeft,
  trash,
  usersGroup,
  worldDownload,
  x,
  externalLink,
  folderOpen,
  link,
  share,
  zoomIn,
  zoomOut,
} as const;

export type IconName = keyof typeof ICONS;

/** `name` drawn in the text's colour, `size` pixels square. */
export function icon(name: IconName, size = 14): TemplateResult {
  return html`<span class="icon" style="--icon:calc(${size} * var(--px))" aria-hidden="true"
    >${unsafeHTML(ICONS[name])}</span
  >`;
}

/** The icon a tool goes by, from the kind the agent gave it. */
export function kindIcon(kind: string): IconName {
  switch (kind) {
    case "read":
      return "file";
    case "edit":
      return "filePencil";
    case "delete":
      return "trash";
    case "move":
      return "arrowsRightLeft";
    case "search":
      return "search";
    case "execute":
      return "terminal";
    case "think":
      return "brain";
    case "fetch":
      return "worldDownload";
    case "switch_mode":
      return "toggleLeft";
    default:
      return "code";
  }
}
