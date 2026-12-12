---
name: upload-with-transcript
description: Review and upload a video with a supplied transcript to this Vitrina library.
---

# Upload a video with its transcript

Use the `upload-file` workflow. Confirm the operator has reviewed the transcript
and understands that viewers with search-index access can retrieve its text.
Use `vitrina metadata --no-agent --file <video> --transcript <reviewed-text>` to
preserve supplied text without sending it to a model. Keep reviewed timecodes and
check an indexed phrase after activation.

If a transcript was not supplied, check whether this instance has an approved
local transcription workflow. Do not invoke a cloud service or claim the CLI
generated a transcript simply because it accepted a transcript path.
