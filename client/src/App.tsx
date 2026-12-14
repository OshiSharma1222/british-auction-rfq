import { Link, Route, Routes } from 'react-router';
import { AuctionDetails } from './pages/AuctionDetails';
import { AuctionList } from './pages/AuctionList';
import { CreateRfq } from './pages/CreateRfq';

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
          <Route path="/rfqs/new" element={<CreateRfq />} />
          <Route path="/rfqs/:id" element={<AuctionDetails />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
