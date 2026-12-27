import './HomePage.css'

// Plain <a> links on purpose: supabaseClient.js picks its auth storage key from
// the URL at page load, so moving to /manager or /kitchen needs a full load.
// A router <Link> would leave staff and customer logins sharing one key.
function HomePage() {
  return (
    <main className="home">
      <h1>Old Monk Food Street</h1>
      <p>To order food, scan the QR code on your table.</p>
      <nav aria-label="Staff sign-in">
        <h2>Staff sign-in</h2>
        <a href="/manager">Stall manager</a>
        <a href="/kitchen">Kitchen</a>
      </nav>
    </main>
  )
}

export default HomePage
