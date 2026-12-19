-- What suits writing a prompt, and what the Chat asks of the prompt. It runs
-- before the user's own configuration, which may change any of it.
--
-- `channel` is the Chat's, to tell it what changed; `background`, when given,
-- how light the page's window is.
local channel, background = ...

local o = vim.o
o.showmode = false
o.ruler = false
o.laststatus = 0
o.cmdheight = 0
o.shortmess = o.shortmess .. "IcF"
-- How many lines a paste or an undo changed is in plain sight in the prompt.
o.report = 2147483647
o.number = false
o.relativenumber = false
o.signcolumn = "no"
o.foldcolumn = "0"
o.cursorline = false
o.wrap = true
o.linebreak = true
o.swapfile = false
vim.opt.fillchars:append({ eob = " " })
-- A completion is chosen before it is written, as in a text field.
o.completeopt = "menuone,noinsert"
if type(background) == "string" then
  o.background = background
end

-- Defaults only, so that a configuration or a colour scheme may draw them
-- its own way; a scheme's `:highlight clear` takes them away, so they are
-- given again after each.
local function highlights()
  vim.api.nvim_set_hl(0, "AdroitChatToken", { default = true, link = "Special" })
  vim.api.nvim_set_hl(0, "AdroitChatHint", { default = true, link = "Comment" })
end
highlights()
vim.api.nvim_create_autocmd("ColorScheme", { callback = highlights })

local M = {}
package.loaded["adroit_chat"] = M

-- The prompt is this buffer in this window, whatever else the user opens.
local buf = vim.api.nvim_get_current_buf()
local win = vim.api.nvim_get_current_win()
local tokens = vim.api.nvim_create_namespace("adroit_chat_tokens")
local hint = vim.api.nvim_create_namespace("adroit_chat_hint")
-- Where the Chat put the caret, past the end of a line where Neovim's
-- normal mode cannot hold it, for insert mode to start there.
local wanted

-- How many screen lines the text takes, its hint included, for the page to
-- draw no more and no fewer, blank lines included.
local function tell_height()
  local height = vim.api.nvim_win_text_height(win, {}).all
  vim.rpcnotify(channel, "adroit_chat_height", height)
end

local function lines()
  return vim.api.nvim_buf_get_lines(buf, 0, -1, false)
end

-- The byte offset into `text` that is `unit` UTF-16 code units in, as the
-- page counts; a unit inside a character counts as the end of it.
local function byte_of(text, unit)
  local i, units = 1, 0
  while i <= #text and units < unit do
    local b = text:byte(i)
    local size = b >= 0xF0 and 4 or b >= 0xE0 and 3 or b >= 0xC0 and 2 or 1
    units = units + (size == 4 and 2 or 1)
    i = i + size
  end
  return math.min(i - 1, #text)
end

-- The line, from 0, and the byte in it of `byte` bytes into `all` joined
-- by newlines.
local function place(all, byte)
  for row, line in ipairs(all) do
    if byte <= #line then
      return row - 1, byte
    end
    byte = byte - #line - 1
  end
  return #all - 1, #all[#all]
end

local function caret(row, col)
  wanted = { row + 1, col }
  vim.api.nvim_win_set_cursor(win, wanted)
end

-- The bytes into the text joined by newlines of `col` bytes into line `row`,
-- from 1.
local function offset(all, row, col)
  for r = 1, row - 1 do
    col = col + #all[r] + 1
  end
  return col
end

-- The byte in line `row` just past the character `col` bytes into it.
local function past(all, row, col)
  local line = all[row] or ""
  local b = line:byte(col + 1)
  if not b then
    return col
  end
  return col + (b >= 0xF0 and 4 or b >= 0xE0 and 3 or b >= 0xC0 and 2 or 1)
end

-- The caret and the anchor, in bytes. Neovim's visual selection takes in the
-- character at either end; the page's is half-open, so the end that comes
-- later is told past its character. A block is told as no selection, for
-- the page has none like it.
local function selection(all, kind)
  local cursor = vim.api.nvim_win_get_cursor(win)
  local crow, ccol = cursor[1], cursor[2]
  local caret = offset(all, crow, ccol)
  if kind ~= "v" and kind ~= "V" then
    return caret, caret
  end
  local v = vim.fn.getpos("v")
  local vrow, vcol = v[2], v[3] - 1
  local forward = crow > vrow or (crow == vrow and ccol >= vcol)
  if kind == "V" then
    local first, last = math.min(crow, vrow), math.max(crow, vrow)
    local from, to = offset(all, first, 0), offset(all, last, #all[last])
    if forward then
      return to, from
    end
    return from, to
  end
  if forward then
    return offset(all, crow, past(all, crow, ccol)), offset(all, vrow, vcol)
  end
  return caret, offset(all, vrow, past(all, vrow, vcol))
end

-- The text, the caret and the anchor in bytes, and whether the user is
-- inserting, for the Chat to tell the page; it leaves out what did not
-- change.
function M.tell(mode)
  local all = lines()
  mode = mode or vim.api.nvim_get_mode().mode
  local kind = mode:sub(1, 1)
  local caret, anchor = selection(all, kind)
  vim.rpcnotify(channel, "adroit_chat_changed", table.concat(all, "\n"), caret, anchor, kind == "i")
end

function M.text()
  return table.concat(lines(), "\n")
end

-- `text` in place of what it held, the caret `at` bytes into it or at its end.
function M.set(text, at)
  if at == vim.NIL then
    at = nil
  end
  local all = vim.split(text, "\n", { plain = true })
  vim.api.nvim_buf_set_lines(buf, 0, -1, false, all)
  -- What Neovim said was of the text before; it takes nothing back by itself.
  -- Before the page is attached there is nothing said, and no one to tell.
  if #vim.api.nvim_list_uis() > 0 then
    vim.api.nvim_echo({ { "" } }, false, {})
  end
  caret(place(all, at or #text))
  M.tell()
end

-- `text` in place of the range `from` to `to`, in UTF-16 code units, the
-- caret after it.
function M.replace(from, to, text)
  local all = lines()
  local joined = table.concat(all, "\n")
  local first, last = byte_of(joined, math.min(from, to)), byte_of(joined, math.max(from, to))
  local start_row, start_col = place(all, first)
  local end_row, end_col = place(all, last)
  local new = vim.split(text, "\n", { plain = true })
  vim.api.nvim_buf_set_text(buf, start_row, start_col, end_row, end_col, new)
  if #new == 1 then
    caret(start_row, start_col + #new[1])
  else
    caret(start_row + #new - 1, #new[#new])
  end
  M.tell()
end

-- The ranges, in UTF-16 code units, drawn as mention tokens in place of
-- those drawn before.
function M.marks(ranges)
  vim.api.nvim_buf_clear_namespace(buf, tokens, 0, -1)
  local all = lines()
  local joined = table.concat(all, "\n")
  for _, range in ipairs(ranges) do
    local start_row, start_col = place(all, byte_of(joined, range[1]))
    local end_row, end_col = place(all, byte_of(joined, range[2]))
    vim.api.nvim_buf_set_extmark(buf, tokens, start_row, start_col, {
      end_row = end_row,
      end_col = end_col,
      hl_group = "AdroitChatToken",
      strict = false,
    })
  end
end

-- `text` drawn after the text, never written into it; nothing for `nil`. It
-- is drawn on one line, its line breaks as spaces.
function M.hint(text)
  vim.api.nvim_buf_clear_namespace(buf, hint, 0, -1)
  if text == nil or text == vim.NIL or text == "" then
    tell_height()
    return
  end
  local last = vim.api.nvim_buf_line_count(buf) - 1
  local line = vim.api.nvim_buf_get_lines(buf, last, last + 1, false)[1]
  local one_line = text:gsub("\r\n", " "):gsub("[\r\n]", " ")
  vim.api.nvim_buf_set_extmark(buf, hint, last, #line, {
    virt_text = { { one_line, "AdroitChatHint" } },
    virt_text_pos = "inline",
  })
  tell_height()
end

function M.background(value)
  o.background = value
end

-- A prompt is written from the start, as in a text field, from where the
-- Chat put the caret.
vim.api.nvim_create_autocmd("UIEnter", {
  once = true,
  callback = function()
    local at = wanted or vim.api.nvim_win_get_cursor(win)
    local line = vim.api.nvim_buf_get_lines(buf, at[1] - 1, at[1], false)[1] or ""
    -- Neovim's startup moves the cursor back to the first line.
    vim.api.nvim_win_set_cursor(win, at)
    if at[2] >= #line then
      vim.cmd("startinsert!")
    else
      vim.cmd("startinsert")
    end
  end,
})

vim.api.nvim_create_autocmd(
  { "TextChanged", "TextChangedI", "TextChangedP", "CursorMoved", "CursorMovedI", "ModeChanged" },
  {
    callback = function(event)
      M.tell(event.event == "ModeChanged" and vim.v.event.new_mode or nil)
    end,
  }
)
vim.api.nvim_create_autocmd(
  { "UIEnter", "TextChanged", "TextChangedI", "TextChangedP", "VimResized", "WinResized" },
  { callback = tell_height }
)
