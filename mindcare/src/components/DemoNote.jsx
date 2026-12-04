import React from 'react'

// MindCare is a portfolio demo. This line says so at the top of every page,
// so no one mistakes it for a real practice or expects a reply.
const DemoNote = () => {
  return (
    <aside aria-label="About this demo" className="on-dark bg-brand-dark text-stone-200">
      <div className="container mx-auto px-5 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm">
        <p>MindCare and its team are made up. Nothing you type here is sent anywhere.</p>
        <a
          href="https://lamokodieh-ops.github.io/projects/"
          className="font-semibold text-white underline underline-offset-4 decoration-white/40 hover:decoration-white"
        >
          All my projects
        </a>
      </div>
    </aside>
  )
}

export default DemoNote
