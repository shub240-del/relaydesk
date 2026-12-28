import {
  Layers3,
  ArrowUpRight,
  Check,
  ShieldCheck,
  FileCheck2,
  MailCheck,
  CalendarDays,
} from "lucide-react";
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
          <small>STUDENT SUPPORT &nbsp; / &nbsp; ATTENDANCE</small>
          <h1>
            A thoughtful
            <br />
            follow-up starts
            <br />
            with <em>the facts.</em>
          </h1>
          <p>
            Check attendance records, trace every count to its source and review
            a family check-in before it goes anywhere.
          </p>
          <a href="/demo" className="button button-primary">
            Try a sample case <ArrowUpRight size={18} />
          </a>
        </div>
        <div className="art">
          <article>
            <div>
              <span>
                <CalendarDays size={19} /> Attendance register
              </span>
              <small>AT-0724</small>
            </div>
            <h2>Casey Morgan</h2>
            <p>Grade 7 · Last 20 school days</p>
            <div className="calendar">
              {Array.from({ length: 20 }, (_, i) => (
                <span
                  key={i}
                  className={[2, 7, 8, 16].includes(i) ? "absent" : ""}
                >
                  {i + 1}
                </span>
              ))}
            </div>
            <div>
              <span>16 present</span>
              <span>4 absent</span>
            </div>
            <footer>
              <ShieldCheck /> Verified against source <Check size={17} />
            </footer>
          </article>
          <small>FICTIONAL RECORD &nbsp; / &nbsp; 01</small>
        </div>
      </section>
      <section className="features">
        {[
          [
            CalendarDays,
            "Import a register",
            "Keep each attendance version on file.",
          ],
          [
            FileCheck2,
            "Check the evidence",
            "Catch mismatches before drafting.",
          ],
          [
            MailCheck,
            "Review the draft",
            "Approval stays internal. Nothing is sent.",
          ],
        ].map(([Icon, title, desc]) => (
          <div key={String(title)}>
            <Icon size={23} />
            <strong>{String(title)}</strong>
            <p>{String(desc)}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
