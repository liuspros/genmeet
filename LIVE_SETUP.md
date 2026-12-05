# Live classes (LiveKit): one-time setup

1. Vercel environment variables: LIVEKIT_URL (wss://...), LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
2. LiveKit dashboard, Settings, Webhooks: add https://thegenmeet.vercel.app/api/live/webhook
   (needed for live attendance, and for recording).
3. Recording is optional. It needs a storage bucket. Set S3_BUCKET, S3_ACCESS_KEY, S3_SECRET, S3_REGION, S3_ENDPOINT
   and S3_PUBLIC_BASE (the public address of the bucket). Without them, the Record checkbox is ignored.
4. Redeploy.

Routes: /api/live/start, /api/live/token, /api/live/end, /api/live/webhook
Web pages: /schedule/new (Start class now), /live/[id] (lecturer studio and student view)

Lecturer flow on the web: Start class now creates the class quietly, the pre-join screen checks camera and mic,
and students' phones ring only when the lecturer presses Go live (/api/live/ring).
When everyone leaves, LiveKit closes the room and the webhook marks the class ended (event room_finished).

New in this version (no new environment variables needed)
- Class controls: /api/live/control (lock, unlock, let speak, mute, remove, allow back)
- Polls: /api/live/poll   Slides: /api/live/slides (upload a page) and /api/live/slide/[set]/[n] (serve a page)
- Slides are stored in Firestore (collection liveSlides). Polls use livePolls and livePollVotes. The server reads and writes them with the admin key, so no rules change is needed.
- Camera choice, slide page and the poll are announced through LiveKit participant metadata and data messages.

Whiteboard and clean-up (this version)
- Whiteboard: lecturer button in the class bar. Strokes are sent as small data messages; a saved copy (/api/live/board, Firestore collection liveBoards) lets late joiners see what is already drawn.
- Clean-up: the minute-by-minute alert job (/api/notify/tick, already pinged by cron-job.org) now also deletes old live data about once a day:
  slide pictures after 7 days, whiteboards after 14 days, polls and votes after 60 days. Attendance is kept.
  Change the days with SLIDES_KEEP_DAYS, BOARD_KEEP_DAYS, POLL_KEEP_DAYS. The tick response shows what was removed (field "cleaned").
- No new Firestore index is needed.

Video quality (this version)
- The lecturer picks the class's top quality on the pre-join screen: Standard (camera up to 540p, screen up to 720p) or HD (camera up to 720p, screen up to 1080p). It is fixed once the class is live.
- Several qualities are sent at once (simulcast). A quality nobody is watching is paused automatically.
- Each student chooses: Auto, Data saver, Standard, HD (only when the class is HD) or Audio only. The choice is remembered on that device.
- The ceiling is saved on the meeting (field quality) when the lecturer goes live, and returned by /api/live/token so the phone camera follows it.
