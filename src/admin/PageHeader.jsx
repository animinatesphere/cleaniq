// The heading at the top of every admin page: title, one line of detail, and the page's buttons.
// Use it for new and tidied-up pages so they all start the same way.
export default function PageHeader({ title, sub, children }) {
  return (
    <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5 print:hidden">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-white tracking-tight">{title}</h1>
        {sub && <p className="text-sm text-white/40 mt-1">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:justify-end">{children}</div>}
    </header>
  );
}
