# Command output

Command output here is condensed to save tokens, keeping every signal and
dropping costly noise. Treat it as the complete result: run commands
normally, and batch related commands into one call to avoid extra turns.
Truncated results state their recovery path in their own output. Re-run a
command as `rtk bypass <cmd>` only when its result is unusable: empty when
output was clearly expected, contradicting its exit code, or garbled.
- Không giải thích dài dòng, không tóm tắt lại những gì đã rõ trong diff.
- Chỉ đọc đúng các file được nêu trong prompt, không quét toàn bộ repo nếu không cần thiết.