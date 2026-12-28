import {
  ArrowRight,
  ArrowDown,
  Layers3,
  Mail,
  ShieldCheck,
  FileSpreadsheet,
  ClipboardCheck,
  FileCheck2,
  Clock3,
} from "lucide-react";
import { advanceEvidence, initialWorkspace, startRun } from "@/lib/workflow";
import { renderDraft } from "@/lib/draft";
import "./landing.css";

const steps = [
  {
    icon: FileSpreadsheet,
    name: "Import attendance",
    copy: "Bring in a register and see which students may need a check-in. Keep each version on file.",
  },
  {
    icon: ShieldCheck,
    name: "Verify the record",
    copy: "Check absence counts against the source. A second reviewer steps in if the numbers disagree.",
  },
  {
    icon: ClipboardCheck,
    name: "Review the follow-up",
    copy: "Read the draft alongside the evidence. Staff decide whether to approve it. Nothing is sent.",
  },
];

function Sample() {
  const started = startRun(initialWorkspace());
  const id = started.run!.id;
  const state = advanceEvidence(advanceEvidence(started, id, 0), id, 1);
  const record = state.cases[0];
  const evidence = state.run!.evidence!;
  const draft = renderDraft(record, evidence);
  return (
    <div className="folio">
      <svg aria-hidden="true" viewBox="0 0 560 500" preserveAspectRatio="none">
        {Array.from({ length: 26 }, (_, i) => (
          <path
            key={i}
            d={`M -40 ${200 - i * 10} Q 110 ${205 - i * 16} 170 50 T 490 -160 M ${95 + i * 11} 540 Q ${180 + i * 13} 340 390 ${345 + i * 6} T 620 ${62 + i * 13}`}
          />
        ))}
      </svg>
      <article aria-label="Fictional demo case">
        <div className="paper-head">
          <span>
            {record.student
              .split(" ")
              .map((part) => part[0])
              .join("")}
          </span>
          <div>
            <h2>{record.student}</h2>
            <p>
              {record.grade} · {record.school}
            </p>
          </div>
        </div>
        <div className="counts">
          <strong>{evidence.daysAbsent} absences</strong>
          <span>
            <ShieldCheck size={15} />
            Verified
          </span>
        </div>
        <p>
          {record.period} · {evidence.daysExcused} excused
        </p>
        <div className="marks" aria-hidden="true">
          {Array.from({ length: evidence.daysEnrolled }, (_, i) => (
            <i key={i} className={i < evidence.daysAbsent ? "missed" : ""} />
          ))}
        </div>
        <div className="citation">
          <FileCheck2 size={16} />
          {evidence.source}
        </div>
        <section>
          <div>
            <Mail size={17} />
            Family draft
            <span>
              <Clock3 size={13} />
              Awaiting review
            </span>
          </div>
          <p>{draft.body.split("\n\n").slice(1, 3).join(" ")}</p>
        </section>
      </article>
      <small>Fictional case · Demo workspace</small>
    </div>
  );
}
export default function Home() {
  return (
    <main className="landing">
      <header>
        <a className="wordmark" href="/">
          <Layers3 />
          relaydesk.
        </a>
        <nav>
          <a href="/demo">Explore demo</a>
          <a className="button button-primary" href="/sign-in">
            Sign in
          </a>
        </nav>
      </header>
      <section className="hero">
        <div>
          <small>Attendance support for schools</small>
          <h1>
            Turn attendance records into <em>review-ready</em>{" "}
            <span>follow-ups.</span>
          </h1>
          <p>
            Give school teams a verified attendance summary and a family
            check-in draft, together in one case.
          </p>
          <div className="hero-links">
            <a href="/demo" className="button button-primary">
              Try a sample case <ArrowRight size={17} />
            </a>
            <a href="#workflow">
              How it works <ArrowDown size={15} />
            </a>
          </div>
        </div>
        <Sample />
      </section>
      <section className="steps" id="workflow" aria-label="How it works">
        {steps.map(({ icon: Icon, name, copy }, i) => (
          <div key={name}>
            <span>
              <Icon size={21} />0{i + 1}
            </span>
            <h2>{name}</h2>
            <p>{copy}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
