import { Link, Route, Routes } from 'react-router';

export function App() {
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          British Auction <span>RFQ</span>
        </Link>
      </header>
      <main className="page">
        <Routes>
          <Route path="/" element={<p>Auctions will be listed here.</p>} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
