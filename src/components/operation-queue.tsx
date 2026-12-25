import { Check, CircleAlert, Clock3, ListOrdered, LoaderCircle, X } from "lucide-react";
import { Dialog, Popover } from "radix-ui";
import * as React from "react";

import { labels, message } from "@/i18n";
import { publishIssue } from "@/issues";
import { finish, type Job, schedule } from "@/queue";

import { managers } from "./managers";
import { Button } from "./ui/button";

export type Submit = (job: Job | Job[]) => void;
type Result = Pick<Job, "manager" | "title"> & { error: string; id: number };
type State = { running?: Job; jobs: Job[]; prompt?: Job[]; recent: Result[] };
export function useOperationQueue(
    held: boolean,
    before: (guard: import("@/queue").Guard, python?: string) => Promise<void>,
) {
    const [state, set] = React.useState<State>({ jobs: [], recent: [] });
    const head = state.jobs[0];
    const started = React.useRef(new WeakSet<Job>());
    const current = held ? state.running : head;
    const authorized = React.useRef(new WeakSet<object>());
    const serial = React.useRef(0);
    const submit = React.useCallback<Submit>(
        (job) => {
            set((prev) => {
                if (prev.prompt) {
                    return prev;
                }
                const jobs = schedule(prev.jobs, Array.isArray(job) ? job : [job]);
                if (!jobs.length) {
                    return prev;
                }
                return prev.jobs.length || held ? { ...prev, prompt: jobs } : { ...prev, jobs };
            });
        },
        [held],
    );
    const accept = React.useCallback(
        () =>
            set((prev) =>
                prev.prompt
                    ? { ...prev, jobs: [...prev.jobs, ...prev.prompt], prompt: undefined }
                    : prev,
            ),
        [],
    );
    const cancel = React.useCallback(() => set((prev) => ({ ...prev, prompt: undefined })), []);
    const remove = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        const key = event.currentTarget.value;
        set((prev) => ({
            ...prev,
            jobs: prev.jobs.filter(
                (j, index) => (index === 0 && prev.running === j) || j.keys[0] !== key,
            ),
        }));
    }, []);
    React.useEffect(() => {
        if (!current || held || started.current.has(current)) {
            return;
        }
        started.current.add(current);
        const id = ++serial.current;
        const execute = async () => {
            const { manager, title } = current;
            let error = "";
            let rejected = false;
            try {
                set((prev) => ({ ...prev, running: current }));
                if (current.guard && (!current.group || !authorized.current.has(current.group))) {
                    rejected = true;
                    await before(current.guard, current.snapshotPython);
                    if (current.group) {
                        authorized.current.add(current.group);
                    }
                    rejected = false;
                }
                await current.run();
            } catch (e) {
                error = (e instanceof Error ? e.message : String(e)) || "error";
            }
            const result = { manager, title, id, error };
            set((prev) => ({
                ...prev,
                jobs: rejected
                    ? prev.jobs.slice(1).filter((j) => !current.group || j.group !== current.group)
                    : finish(prev.jobs, error),
                running: undefined,
                recent: [result, ...prev.recent].slice(0, 10),
            }));
        };
        void execute();
    }, [current, held, before]);
    return { state, current, submit, accept, cancel, remove };
}
type Queue = ReturnType<typeof useOperationQueue>;
export function QueueBar({ queue, lang, hidden }: { queue: Queue; lang: number; hidden: boolean }) {
    const { jobs, prompt, recent } = queue.state;
    const name = labels.operationQueue[lang];
    const last = recent[0];
    const notified = React.useRef(0);
    React.useEffect(() => {
        if (last?.error && notified.current !== last.id) {
            notified.current = last.id;
            publishIssue(managers[last.manager][0] + " · " + last.title, message(last.error, lang));
        }
    }, [last, lang]);
    return (
        <>
            {!hidden && (
                <Popover.Root>
                    <Popover.Trigger asChild>
                        <Button
                            variant="ghost"
                            aria-label={name}
                            title={name}
                            size="icon"
                            className="queue-trigger"
                        >
                            {jobs.length ? (
                                <LoaderCircle className="animate-spin" />
                            ) : (
                                <ListOrdered />
                            )}
                            {jobs.length > 0 && <span className="counter">{jobs.length}</span>}
                        </Button>
                    </Popover.Trigger>
                    <Popover.Portal>
                        <Popover.Content
                            className="popup operation-queue"
                            align="end"
                            sideOffset={6}
                            collisionPadding={12}
                            aria-label={name}
                        >
                            <strong>{name}</strong>
                            {!jobs.length && <p>{labels.queueEmpty[lang]}</p>}
                            {jobs.map((job, i) => (
                                <div key={job.keys[0]} className="queue-row">
                                    {job === queue.current ? (
                                        <LoaderCircle className="animate-spin" />
                                    ) : (
                                        <Clock3 />
                                    )}
                                    <div>
                                        <b>{job.title}</b>
                                        <small>
                                            {managers[job.manager][0]} ·{" "}
                                            {job === queue.current
                                                ? labels.running[lang]
                                                : labels.queued[lang] +
                                                  " · " +
                                                  (queue.current ? i : i + 1)}
                                        </small>
                                    </div>
                                    {job !== queue.current && (
                                        <Button
                                            size="icon"
                                            variant="ghost"
                                            title={labels.dequeue[lang]}
                                            aria-label={labels.dequeue[lang] + " · " + job.title}
                                            value={job.keys[0]}
                                            onClick={queue.remove}
                                        >
                                            <X />
                                        </Button>
                                    )}
                                </div>
                            ))}
                            {!!recent.length && <strong>{labels.history[lang]}</strong>}
                            {recent.map((r) => (
                                <div className="queue-row" key={r.id}>
                                    {r.error ? (
                                        <CircleAlert className="danger" />
                                    ) : (
                                        <Check className="good" />
                                    )}
                                    <div>
                                        <b>{r.title}</b>
                                        <small>
                                            {managers[r.manager][0]} ·{" "}
                                            {r.error ? labels.failed[lang] : labels.done[lang]}
                                        </small>
                                    </div>
                                </div>
                            ))}
                        </Popover.Content>
                    </Popover.Portal>
                </Popover.Root>
            )}
            <Dialog.Root open={!!prompt} onOpenChange={queue.cancel}>
                <Dialog.Portal>
                    <Dialog.Overlay className="veil" />
                    <Dialog.Content className="confirmation modal">
                        <Dialog.Title>{labels.queueQuestion[lang]}</Dialog.Title>
                        <Dialog.Description>
                            {prompt && managers[prompt[0].manager][0]} · {prompt?.[0].title}{" "}
                            {prompt && prompt.length > 1 && " + " + (prompt.length - 1)}
                        </Dialog.Description>
                        <p>{labels.queueHint[lang]}</p>
                        <Button onClick={queue.accept}>{labels.enqueue[lang]}</Button>
                        <Button variant="outline" onClick={queue.cancel}>
                            {labels.cancel[lang]}
                        </Button>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
        </>
    );
}
