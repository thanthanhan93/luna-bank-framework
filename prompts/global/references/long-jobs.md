# Long jobs

Read before starting a job that runs over about 10 minutes or has unknown length.

## Before the start

- Check the job's config, inputs and device against the owner's request.
- Run a few units end to end and check their output.
- Make the job resumable, and start it detached.
- On a shared host, use only the devices the owner names; with none named, take only the devices you need with enough free memory, and state which you took.
- Judge a device busy only by measured use; when devices are busy, wait instead of asking.
- Run paid compute only within a spend cap the owner sets; ask once if none is set.
  Copy its outputs to the owner's disk, stop the compute, and confirm it stopped.

## Watching

- Watch each job with one waiter that fires only on a job event (end, crash, stall, new result) or after 50 minutes without one.
- A crash is a nonzero exit, an error line, a non-finite metric, or a lost process.
- A stall is no progress for about 3 times the expected time per unit, or an idle device with work queued.
- Give the waiter no other time cap of your own; re-arm it whenever a runtime cap ends it.
- At each session start, wake or context compaction, first check your jobs and re-arm their waiters.
- Post each new result as it lands, and at least one line every 50 minutes with the ETA: a wake after the prompt cache expires pays to reread the whole context.

## Ending a turn or a job

- When you end a turn to wait on a job, name what runs, its ETA, and your next step.
- When you stop a job, say why and how to resume it.
- Stop leftover jobs and helpers, yours and your ended sessions', by process tree and PID, never by name match.
- When you cannot wait on a job, give the owner the command, a handoff, and a prompt to process the result next session.
