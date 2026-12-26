import { useState } from 'react'
import { BENCH, BUDGET, DEMOS, DROP_IN, HERO, PRESETS, REPO, TIMEOUT_MS, toVn, type Metric } from './data.ts'
import { Graph } from './Graph.tsx'
import { Code, Section, Tabs } from './ui.tsx'

const INSTALL = {
  agent: `Set up Vein from ${REPO} and read its README.`,
  terminal: `git clone ${REPO} && cd vein/examples/minimal-starter && nub install && nub run dev`,
}

function Install() {
  const [tab, setTab] = useState<keyof typeof INSTALL>('agent')
  const [status, setStatus] = useState<'copy' | 'copied' | 'copy failed'>('copy')
  const copy = () =>
    navigator.clipboard.writeText(INSTALL[tab]).then(() => setStatus('copied'), () => setStatus('copy failed'))
  return (
    <>
      <Tabs items={['agent', 'terminal']} value={tab} onChange={(t) => { setTab(t); setStatus('copy') }} />
      <div className="install">
        <code>{INSTALL[tab]}</code>
        <button onClick={copy}>{status}</button>
      </div>
    </>
  )
}

const fmt = (v: number): string => (v >= 100 ? v.toFixed(0) : v.toFixed(2))

function Bench({ metric }: { readonly metric: Metric }) {
  return (
    <div className="bench">
      <div className="row head">
        <span>nodes</span>
        <span>vein vs {metric.rival} (100%)</span>
        <span />
        <span>vein</span>
        <span>{metric.rival}</span>
      </div>
      {metric.rows.map(({ scale, vein, rival }) => {
        const other = rival ?? TIMEOUT_MS
        const ratio = other / vein
        const max = Math.max(vein, other)
        return (
          <div className="row" key={scale}>
            <span>{scale}</span>
            <span className="bar" style={{ width: `${(other / max) * 100}%` }}>
              <i style={{ width: `${(vein / other) * 100}%` }} />
            </span>
            <span className={ratio >= 1 ? 'win' : 'loss'}>
              {rival === null ? '>' : ''}
              {(ratio >= 1 ? ratio : 1 / ratio).toFixed(rival === null ? 0 : 1)}× {ratio >= 1 ? metric.better : metric.worse}
            </span>
            <span>{fmt(vein)} {metric.unit}</span>
            <span className="dim">{rival === null ? 'timeout' : `${fmt(rival)} ${metric.unit}`}</span>
          </div>
        )
      })}
    </div>
  )
}

export function App() {
  const [metric, setMetric] = useState<keyof typeof BENCH>('mount')
  const [preset, setPreset] = useState<keyof typeof PRESETS>('circuit')
  return (
    <main>
      <nav>
        <a href="#demos">demos [{DEMOS.length}]</a>
        <a href={REPO}>github ↗</a>
      </nav>

      <header>
        <div>
          <h1>
            <svg viewBox="0 0 32 32" aria-hidden>
              <path d="M6 16 C14 16 14 6 26 6 M6 16 C14 16 14 26 26 26" />
              <circle cx="6" cy="16" r="4" />
              <circle cx="26" cy="6" r="4" />
              <circle cx="26" cy="26" r="4" />
            </svg>
            vein
          </h1>
          <p>
            a node graph engine for <mark>a million nodes</mark>.<br />
            <mark>written in blood</mark>, compiled to <mark>wasm</mark>, drops into <mark>react</mark>.<br />
            no garbage collector. zero unsafe. 45 KiB.
          </p>
          <p className="dim"><em>early pre-alpha.</em> apis will change.</p>
          <Install />
          <div className="links">
            <a href={REPO}>GitHub ↗</a>
            <a href="#demos">Demos ↓</a>
            <a href="https://github.com/anomalyco/blood">Blood ↗</a>
          </div>
        </div>
        <Graph preset={HERO} />
      </header>

      <Section
        id="fast"
        title="really fast"
        rail={
          <>
            <p><mark>33 ms</mark> to mount a million nodes in chrome. react flow times out at 100k.</p>
            <a href={`${REPO}/blob/main/benchmarks/README.md`}>full results ↗</a>
          </>
        }
      >
        <Tabs items={['mount', 'pan', 'memory']} value={metric} onChange={setMetric} />
        <p className="dim">chrome 159, m2 pro, react flow 13.1, a fresh tab per run. lower is better.</p>
        <Bench metric={BENCH[metric]} />
      </Section>

      <Section id="ir" title="one ir" rail={<p>circuits, workflows, shaders and statecharts are all nodes and wires. one small ir runs them all.</p>}>
        <Tabs items={['circuit', 'workflow', 'shader', 'statechart']} value={preset} onChange={setPreset} />
        <p className="dim">the same graph as <code>.vn</code> source. <b>▸ drag a node.</b></p>
        <Graph key={preset} preset={PRESETS[preset]} />
        <Code src={toVn(PRESETS[preset])} />
      </Section>

      <Section
        id="drop-in"
        title="drop-in"
        rail={
          <>
            <p>coming from react flow? swap the import. keep your nodes, edges and handlers.</p>
            <a href={`${REPO}/tree/main/examples/minimal-starter`}>starter ↗</a>
          </>
        }
      >
        <Code src={DROP_IN} />
      </Section>

      <Section id="allocs" title="zero allocs" rail={<p>hot paths carry a heap budget of zero. 25 packages, zero <code>unsafe</code>.</p>}>
        <Code src={BUDGET} />
      </Section>

      <Section id="demos" title={`demos [${DEMOS.length}]`} rail={<p>each one is a thin ui over blood wasm.</p>}>
        <ul className="demos">
          {DEMOS.map((d) => (
            <li key={d.slug}>
              <a href={`./demos/${d.slug}/`}>
                {d.title} <span>↗</span>
              </a>
              <p>{d.line}</p>
            </li>
          ))}
        </ul>
      </Section>

      <footer>apache-2.0 · built with blood</footer>
    </main>
  )
}
