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
