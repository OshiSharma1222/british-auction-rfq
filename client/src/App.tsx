import { Link, Route, Routes } from 'react-router';
import { AuctionList } from './pages/AuctionList';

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
          <Route path="/" element={<AuctionList />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
