import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

interface Stats {
  counts: Record<string, string>;
  reasons: Record<string, string>;
  recent: { at: number; action: string; reasons: string[]; ip: string; account: string }[];
}

// The key sits in the URL fragment, which browsers do not send to servers or log there.
const key = location.hash.slice(1);

function Dashboard() {
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState("");

  useEffect(() => {
    const load = () =>
      fetch("/v1/stats", { headers: { authorization: `Bearer ${key}` } })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
        .then((s: Stats) => (setStats(s), setError("")))
        .catch((e: Error) => setError(e.message));
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, []);

  if (error) return <p>Cannot load: {error}</p>;
  if (!stats) return <p>Loading</p>;
  return (
    <main>
      <h1>loginwatch</h1>
      <section>
        {["allow", "challenge", "block"].map((action) => (
          <div key={action} className={action}>
            <b>{stats.counts[action] ?? 0}</b> {action}
          </div>
        ))}
      </section>
      <h2>Why</h2>
      <table>
        <tbody>
          {Object.entries(stats.reasons).sort((a, b) => Number(b[1]) - Number(a[1])).map(([reason, n]) => (
            <tr key={reason}><td>{reason}</td><td>{n}</td></tr>
          ))}
        </tbody>
      </table>
      <h2>Latest stopped</h2>
      <table>
        <tbody>
          {stats.recent.map((r, i) => (
            <tr key={i}>
              <td>{new Date(r.at).toLocaleTimeString()}</td><td className={r.action}>{r.action}</td>
              <td>{r.reasons.join(", ")}</td><td>ip {r.ip}</td><td>account {r.account}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Dashboard />);
