-- Each gift keeps its wrapping paper itself, not only its name, so that a
-- paper changed or taken out later leaves the gifts made with it as they
-- were. The gifts made so far get their papers as they are now. A name
-- with no paper gets none, and with it the default paper, as before.
ALTER TABLE "gifts" ALTER COLUMN "wrapper" SET DATA TYPE jsonb USING CASE "wrapper"
	WHEN 'red-dots' THEN '{"id":"red-dots","paper":"#dc2626","pattern":["●     ","   ●  "],"inks":{"●":"#ffffff"},"ribbon":"#14532d"}'::jsonb
	WHEN 'firs' THEN '{"id":"firs","paper":"#fdf6e3","pattern":["▲     ","   ▲  "],"inks":{"▲":"#15803d"},"ribbon":"#b91c1c"}'::jsonb
	WHEN 'frost' THEN '{"id":"frost","paper":"#e0f2fe","pattern":["❄     ","   ❄  "],"inks":{"❄":"#7dd3fc"},"ribbon":"#0369a1"}'::jsonb
	WHEN 'green' THEN '{"id":"green","paper":"#065f46","pattern":[],"inks":{},"ribbon":"#81ceb0"}'::jsonb
	WHEN 'confetti' THEN '{"id":"confetti","paper":"#fff7ed","pattern":["●   ▲   ","  ■   ◆ "],"inks":{"●":"#ec4899","▲":"#0ea5e9","■":"#f59e0b","◆":"#22c55e"},"ribbon":"#ec4899"}'::jsonb
	WHEN 'kraft' THEN '{"id":"kraft","paper":"#c8a27a","pattern":["♥     ","   ♥  "],"inks":{"♥":"#9a3412"},"ribbon":"#7c2d12"}'::jsonb
END;