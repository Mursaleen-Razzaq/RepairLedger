import '../App.css'
import { Link } from 'react-router-dom'

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  if (name === 'arrow') return <svg {...common}><path d="M4.75 12h14.5M13 5.75 19.25 12 13 18.25" /></svg>
  if (name === 'wrench') return <svg {...common}><path d="M14.5 6.3a5 5 0 0 0-6.8 6.8L3.8 17a2.25 2.25 0 1 0 3.2 3.2l3.9-3.9a5 5 0 0 0 6.8-6.8l-3.1 3.1-3.2-3.2 3.1-3.1Z" /></svg>
  if (name === 'clipboard') return <svg {...common}><rect x="5" y="4.5" width="14" height="17" rx="2" /><path d="M9 4.5v-1h6v1M8.5 10h7M8.5 14h7M8.5 18h4" /></svg>
  if (name === 'people') return <svg {...common}><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM16 4.2a3.5 3.5 0 0 1 0 6.6M17.5 15h.5a3.5 3.5 0 0 1 3.5 3.5V20" /></svg>
  if (name === 'chart') return <svg {...common}><path d="M4 19.5h16M6.5 16V9.5M12 16V5M17.5 16v-4.5" /></svg>
  if (name === 'check') return <svg {...common}><path d="m5 12.5 4.25 4.25L19 7" /></svg>
  if (name === 'menu') return <svg {...common}><path d="M4 7h16M4 12h16M4 17h16" /></svg>
  return <svg {...common}><circle cx="12" cy="12" r="8" /></svg>
}

const features = [
  { icon: 'clipboard', title: 'Repair orders that stay organized', text: 'Keep job details, inspection notes, parts, and status together from check-in to pickup.' },
  { icon: 'people', title: 'Customer and vehicle history', text: 'Find the context behind every visit without digging through paper folders or old messages.' },
  { icon: 'chart', title: 'A clearer view of the day', text: 'See what is waiting, what is in progress, and what is ready for the customer.' },
]

function DashboardPreview() {
  return (
    <div className="product-preview" role="img" aria-label="Illustrative RepairLedger dashboard showing repair orders, ready pickups, and approvals">
      <aside className="preview-rail" aria-hidden="true">
        <div className="rail-mark"><Icon name="wrench" size={17} /></div>
        <span className="rail-active"><Icon name="chart" size={17} /></span>
        <span><Icon name="clipboard" size={17} /></span>
        <span><Icon name="people" size={17} /></span>
      </aside>
      <div className="preview-main">
        <div className="preview-topline">
          <div><span className="preview-eyebrow">MONDAY, OCTOBER 21</span><h2>Good morning, Alex</h2></div>
          <div className="avatar">AM</div>
        </div>
        <div className="preview-stats">
          <div className="preview-stat"><span>Open repair orders</span><strong>08</strong><small>Across today’s workload</small></div>
          <div className="preview-stat"><span>Ready for pickup</span><strong>03</strong><small>Customers to update</small></div>
          <div className="preview-stat"><span>Awaiting approval</span><strong>02</strong><small>Estimates sent</small></div>
        </div>
        <div className="jobs-heading"><strong>Today at the shop</strong><span>View repair orders <Icon name="arrow" size={15} /></span></div>
        <div className="job-row"><span className="job-icon"><Icon name="wrench" size={16} /></span><span className="job-description"><strong>Brake inspection</strong><small>2019 Honda Civic · Maya Patel</small></span><span className="status status-progress">In progress</span></div>
        <div className="job-row"><span className="job-icon"><Icon name="wrench" size={16} /></span><span className="job-description"><strong>Oil change &amp; service</strong><small>2021 Toyota Camry · Jordan Lee</small></span><span className="status status-ready">Ready</span></div>
        <div className="job-row"><span className="job-icon"><Icon name="wrench" size={16} /></span><span className="job-description"><strong>Engine diagnostics</strong><small>2017 Ford F-150 · Sam Rivera</small></span><span className="status status-waiting">Awaiting approval</span></div>
      </div>
    </div>
  )
}

function LandingPage() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="brand" href="#top" aria-label="RepairLedger home">
          <span className="brand-icon"><Icon name="wrench" size={20} /></span>
          <span>Repair<span className="brand-light">Ledger</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#workflow">How it works</a>
          <a href="#about">For your shop</a>
          <Link to="/login">Log in</Link>
        </nav>
        <Link className="button button-primary header-cta" to="/register">Get Started <Icon name="arrow" size={17} /></Link>
        <details className="mobile-menu">
          <summary><Icon name="menu" size={22} /><span className="visually-hidden">Menu</span></summary>
          <nav aria-label="Mobile navigation">
            <a href="#features">Features</a>
            <a href="#workflow">How it works</a>
            <a href="#about">For your shop</a>
            <Link to="/login">Log in</Link>
            <Link className="mobile-menu-cta" to="/register">Get Started</Link>
          </nav>
        </details>
      </header>

      <main id="main">
        <section className="hero section-wrap" id="top">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> MADE FOR THE PEOPLE WHO FIX THINGS</div>
            <h1>Less paperwork.<br /><span>More time under</span><br />the hood.</h1>
            <p className="hero-description">The simple, organized way to run your repair shop. Keep repair orders, customer details, and the workday moving in one place.</p>
            <div className="hero-actions">
              <a className="button button-primary" href="#workflow">See how it works <Icon name="arrow" size={18} /></a>
              <a className="text-link" href="#workflow">Take a look around <span aria-hidden="true">↓</span></a>
            </div>
            <div className="hero-note"><span className="note-check"><Icon name="check" size={14} /></span> Built for independent repair shops</div>
          </div>
          <div className="hero-visual"><div className="visual-orbit orbit-one" /><div className="visual-orbit orbit-two" /><DashboardPreview /><div className="floating-note"><span className="floating-check"><Icon name="check" size={15} /></span><span><strong>One less thing to chase</strong><small>Repair details, all together</small></span></div></div>
        </section>

        <section className="trust-strip" id="about">
          <div className="section-wrap trust-inner"><span className="trust-label">A BETTER WAY TO KEEP THE SHOP MOVING</span><div className="trust-items"><span><Icon name="check" size={16} /> Repair orders</span><span><Icon name="check" size={16} /> Customer records</span><span><Icon name="check" size={16} /> Daily workflow</span></div></div>
        </section>

        <section className="features-section section-wrap" id="features">
          <div className="section-heading"><div><span className="eyebrow">THE RIGHT DETAILS, IN REACH</span><h2>Keep the whole shop<br />on the same page.</h2></div><p>From the first check-in to the final handoff, give every job a clear place to live.</p></div>
          <div className="feature-grid">{features.map((feature, index) => <article className="feature-card" key={feature.title}><div className="feature-icon"><Icon name={feature.icon} size={22} /></div><span className="feature-index">0{index + 1}</span><h3>{feature.title}</h3><p>{feature.text}</p><a href="#workflow" aria-label={`Learn more: ${feature.title}`}>See how it fits <Icon name="arrow" size={16} /></a></article>)}</div>
        </section>

        <section className="workflow-section" id="workflow">
          <div className="section-wrap workflow-inner"><div className="workflow-copy"><span className="eyebrow eyebrow-light">A STEADIER RHYTHM FOR YOUR DAY</span><h2>From keys on the counter to keys back in hand.</h2><p>RepairLedger brings the everyday moving parts of a repair shop into one straightforward workflow, so your team can spend less time searching and more time on the work.</p><a className="button button-light" href="#get-started">See what RepairLedger can do <Icon name="arrow" size={17} /></a></div><div className="workflow-steps"><div className="workflow-step"><span className="step-number">01</span><span className="step-line" /><div><strong>Check in</strong><p>Start with a customer, vehicle, and clear record of the concern.</p></div></div><div className="workflow-step"><span className="step-number">02</span><span className="step-line" /><div><strong>Keep work moving</strong><p>Track the repair order and keep important details close at hand.</p></div></div><div className="workflow-step"><span className="step-number">03</span><span className="step-line" /><div><strong>Close out with clarity</strong><p>Know what is ready and what still needs attention before pickup.</p></div></div></div></div>
        </section>

        <section className="closing-section section-wrap" id="get-started"><div className="closing-card"><div className="closing-mark"><Icon name="wrench" size={23} /></div><span className="eyebrow">YOUR SHOP, A LITTLE MORE IN ORDER</span><h2>Ready to make room<br />for the real work?</h2><p>See how RepairLedger can fit into the way your shop runs.</p><a className="button button-primary" href="#workflow">See how it works <Icon name="arrow" size={17} /></a><div className="closing-decoration" aria-hidden="true"><span /><span /><span /></div></div></section>
      </main>

      <footer className="site-footer section-wrap"><a className="brand" href="#top"><span className="brand-icon"><Icon name="wrench" size={18} /></span><span>Repair<span className="brand-light">Ledger</span></span></a><span>Tools for a well-run repair shop.</span><a href="#top">Back to top ↑</a></footer>
    </>
  )
}

export default LandingPage
