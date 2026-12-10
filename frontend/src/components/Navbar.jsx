import { Link, useLocation, useNavigate } from "react-router-dom";

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await fetch("/auth/logout", {
        credentials: "include",
      });
    } catch (err) {
      // ignore logout errors
    }

    navigate("/login");
  };

  // Hide navbar on login page
  if (
    location.pathname === "/" ||
    location.pathname === "/login"
  ) {
    return null;
  }

  const portal = location.pathname.startsWith("/professor")
    ? {
        title: "Professor Portal",
        home: "/professor/dashboard",
        links: [
          ["Dashboard", "/professor/dashboard"],
          ["Create Assignment", "/professor/create-assignment"],
          ["AI Interviews", "/professor/interviews"],
          ["Notifications", "/professor/notifications"],
        ],
      }
    : location.pathname.startsWith("/hod")
      ? {
          title: "HOD Portal",
          home: "/hod/dashboard",
          links: [
            ["Dashboard", "/hod/dashboard"],
            ["AI Interviews", "/hod/interviews"],
            ["Notifications", "/hod/notifications"],
          ],
        }
      : {
          title: "Admin Portal",
          home: "/admin/dashboard",
          links: [
            ["Dashboard", "/admin/dashboard"],
            ["Departments", "/admin/departments"],
            ["Users", "/admin/users"],
            ["AI Interviews", "/admin/interviews"],
          ],
        };

  return (
    <header className="app-navbar">
      <div className="nav-inner">

        {/* LEFT BRAND */}
        <Link
          to={portal.home}
          className="brand"
        >
          <div className="brand-ring small">
            <span>AF</span>
          </div>

          <div className="brand-info">
            <span className="brand-text">
              AssignFlow
            </span>

            <span className="brand-subtitle">
              {portal.title}
            </span>
          </div>
        </Link>


        {/* RIGHT SIDE */}
        <div className="navbar-right">

          {/* NAVIGATION */}
          <nav className="nav-links">
            {portal.links.map(([label, path]) => (
              <Link
                key={path}
                to={path}
                className={`nav-link ${
                  location.pathname === path
                    ? "active"
                    : ""
                }`}
              >
                {label}
              </Link>
            ))}
          </nav>


          {/* LOGOUT */}
          <button
            className="logout-button"
            onClick={handleLogout}
          >
            Logout
          </button>

        </div>

      </div>
    </header>
  );
}