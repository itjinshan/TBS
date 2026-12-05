import React, { useState, useRef, useEffect } from 'react'
import PropTypes from "prop-types";
import { useSelector, useDispatch, connect } from "react-redux";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { logoutUser, getProfileInfo } from "../../actions/authAction";
import { flushTripSave, resetTrip } from "../../actions/tripAction";
import setAuthToken from "../../utils/setAuthToken";
import LoginModal from '../auth/LoginModal';
import { OPEN_LOGIN_EVENT } from '../../utils/openLogin';
import LanguageSwitcher from './LanguageSwitcher';
// style imports
import { FaUserCircle } from 'react-icons/fa';
import "./Navbar.css";
// media imports
import TBSLogo from "../../images/tbs_logo.png";

const Navbar = () => {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isAuthenticated, user } = useSelector((state) => state.auth);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false); // Modal state
  const dropdownRef = useRef(null);

  useEffect(() => {
    if (localStorage.AccessToken) {
      setAuthToken(localStorage.AccessToken);
      dispatch(getProfileInfo());
      setShowDropdown(false);
    }
  }, [dispatch]);

  // Other components (the chatbot, when a guest runs out of free messages)
  // ask for the login modal through this event; see utils/openLogin.js.
  useEffect(() => {
    const open = () => setShowLoginModal(true);
    window.addEventListener(OPEN_LOGIN_EVENT, open);
    return () => window.removeEventListener(OPEN_LOGIN_EVENT, open);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleLogin = () => {
    setShowLoginModal(true);
  };

  const handleLogout = () => {
    setShowDropdown(false);
    setShowLoginModal(false);
    // Write any edit still waiting out autosave's debounce before the token
    // it needs is cleared.
    dispatch(flushTripSave()).finally(() => {
      dispatch(logoutUser());
      setAuthToken(false);
      // Don't leave the account's trip on screen after logout, or a later
      // visitor edit would copy it into the guest trip (utils/guestTrip.js).
      dispatch(resetTrip());
    });
  };

  const toggleDropdown = () => {
    setShowDropdown(!showDropdown);
  };

  const handleGoToProfile = () => {
    setShowDropdown(false);
    navigate('/profile');
  };

  const handleGoToHistory = () => {
    setShowDropdown(false);
    navigate('/history');
  };

  return (
    <>
    <nav className="navbar">
      <div className="navbar-container">
        <Link to="/" style={{ textDecoration: 'none' }}>
          <div className="navbar-logo">
            <img src={TBSLogo} alt={t('common.logoAlt')} />
          </div>
        </Link>
        
        <div className="navbar-auth">
          <LanguageSwitcher />
          {isAuthenticated ? (
              <div className="profile-container" ref={dropdownRef}>
              <div className="profile-info" onClick={toggleDropdown}>
                <div className="profile-pic">
                  {user?.avatar ? (
                    <img src={user.avatar} alt={t('nav.profilePhotoAlt')} />
                  ) : (
                    <FaUserCircle size={24} />
                  )}
                </div>
                <span className="username">{user?.FirstName || t('nav.userFallback')}</span>
              </div>

              {showDropdown && (
                <div className="dropdown-menu">
                  <div className="dropdown-item" onClick={handleGoToProfile}>{t('nav.myProfile')}</div>
                  <div className="dropdown-item" onClick={handleGoToHistory}>{t('nav.tripHistory')}</div>
                  <div className="dropdown-item">{t('nav.settings')}</div>
                  <div className="dropdown-divider"></div>
                  <div className="dropdown-item" onClick={handleLogout}>{t('nav.logout')}</div>
                </div>
              )}
            </div>
          ) : (
            <button className="login-btn" onClick={handleLogin}>{t('nav.login')}</button>
          )}
        </div>
      </div>
    </nav>

    {!isAuthenticated && (
      <>
      {/* Login Modal */}
        <LoginModal 
        open={showLoginModal}
        onClose={() => setShowLoginModal(false)}
      />
      </>
    )}
    </>
  );
};

Navbar.propTypes = {
  auth: PropTypes.object.isRequired,
};

let mapStateToProps = state => ({
  auth: state.auth,
});

export default connect(
  mapStateToProps,
  { logoutUser, getProfileInfo }
)(Navbar);
