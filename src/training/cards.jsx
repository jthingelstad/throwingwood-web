// Training's three surfaces (docs/TRAINING.md): the picker, the call's spots over the
// pitch and the end card. They say what the engine sent (need().training).
import { lines, markLine, STEP_LINE, title } from "./words.js";

function Steps({ steps, step, pick }) {
  return (
    <div class="training-steps" role="group" aria-label="Set-up">
      {steps.map((s) => (
        <button
          type="button"
          key={s.id}
          class="btn small"
          aria-pressed={String(s.id === step)}
          title={STEP_LINE[s.id]}
          data-test={`training-step-${s.id}`}
          onClick={() => pick(s.id)}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}

export function Picker({ drills, step, setStep, start }) {
  return (
    <div
      class="card training-card"
      role="dialog"
      aria-label="Training"
      data-test="training-picker"
    >
      <h2>Training</h2>
      <Steps steps={drills[0].steps} step={step} pick={setStep} />
      <p class="training-quiet">{STEP_LINE[step]}.</p>
      {drills.map((d, i) => (
        <button
          type="button"
          key={d.id}
          class="training-drill"
          data-default={i === 0 ? "" : undefined}
          data-test={`training-${d.id}`}
          onClick={() => start(d.id)}
        >
          <b>{d.name}</b>
          <span>{d.steps.find((s) => s.id === step).ask}</span>
        </button>
      ))}
    </div>
  );
}

// spots: each choice with its place on the canvas in CSS px
export function Call({ t, spots, call, drills }) {
  return (
    <div class="training-call" role="group" aria-label={t.ask}>
      <div class="training-ask">
        <b>{t.name}</b>
        <p data-test="training-ask">{t.ask}</p>
        <button type="button" class="btn small" onClick={drills}>
          DRILLS
        </button>
      </div>
      {spots.map((c, i) => (
        <button
          type="button"
          key={c.id}
          class="training-spot"
          data-default={i === 0 ? "" : undefined}
          style={{ left: `${c.left}px`, top: `${c.top}px` }}
          data-test={`training-call-${c.id}`}
          onClick={() => call(c.id)}
        >
          <i aria-hidden="true" />
          <span>{c.name}</span>
        </button>
      ))}
    </div>
  );
}

function Costs({ t }) {
  const most = Math.max(...t.choices.map((c) => c.batons));
  return (
    <div class="training-costs" data-test="training-costs">
      <p>Batons to clear them, from each spot</p>
      {t.choices.map((c) => (
        <div key={c.id} class={c.right ? "right" : ""}>
          <i
            aria-hidden="true"
            style={{ width: `${(c.batons / most) * 100}%` }}
          />
          <span>
            {c.name}
            {c.id === t.call.choice ? " (you)" : ""}
          </span>
          <b>{c.batons.toFixed(1)}</b>
        </div>
      ))}
      <p class="training-quiet">
        Measured: the Pro computer, 80 turns from each.
      </p>
    </div>
  );
}

export function End({ t, steps, again, next, drills, watch }) {
  const r = t.reason;
  return (
    <div
      class="card training-card training-end"
      role="dialog"
      aria-label={title(t)}
      data-test="training-end"
    >
      <div class="training-part">
        <p class="training-quiet">{t.name}</p>
        <h2 data-test="training-title">{title(t)}</h2>
        {lines(t).map((l) => (
          <p key={l}>{l}</p>
        ))}
        {t.call && <Costs t={t} />}
      </div>
      <div class="training-part">
        <div class="training-reason" data-test="training-reason">
          <p>{r.text}</p>
          <p class="training-quiet">
            {r.via ? `${r.who}, told by ${r.via}. ` : `${r.who}. `}
            <a href={r.url} target="_blank" rel="noopener noreferrer">
              {r.title}
            </a>
          </p>
        </div>
        {t.marks.map((m) => (
          <p key={m.kind} class="training-quiet">
            {markLine(m, t)}
          </p>
        ))}
        <Steps steps={steps} step={t.step} pick={again} />
        <div class="training-go">
          {t.call && (
            <button
              type="button"
              class="btn small"
              data-test="training-watch"
              onClick={watch}
            >
              WATCH BOTH
            </button>
          )}
          <button
            type="button"
            class="btn small"
            data-test="training-again"
            onClick={() => again(t.step)}
          >
            AGAIN
          </button>
          <button type="button" class="btn small" onClick={drills}>
            DRILLS
          </button>
          <button
            type="button"
            class="btn go small"
            data-default=""
            data-test="training-next"
            onClick={next}
          >
            NEXT
          </button>
        </div>
      </div>
    </div>
  );
}

export function Bar({ text, drills }) {
  return (
    <div class="tray hand-tray training-bar" data-test="training-bar">
      <button type="button" class="btn small" onClick={drills}>
        DRILLS
      </button>
      <span role="status">{text}</span>
    </div>
  );
}
