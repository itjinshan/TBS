import React, { Component } from 'react';
import PropTypes from "prop-types";
import { connect } from "react-redux";
import { withTranslation } from "react-i18next";
import { loginUser, resendVerification } from "../../actions/authAction";
import ForgotPasswordModal from './ForgotPasswordModal';
import RegisterModal from './RegisterModal';
import TextFieldGroup from "../../utils/TextFieldGroup";
import { 
  Dialog,
  DialogContent,
  IconButton,
  Button,
  Divider,
  Typography
} from "@mui/material";
import CloseIcon from '@mui/icons-material/Close';
import GoogleIcon from '@mui/icons-material/Google';
import WechatIcon from '../../utils/WechatIcon';
import TBSLogo from "../../images/tbs_logo.png";
import "./LoginModal.css";


class LoginModal extends Component {
  constructor(props) {
    super(props);
    this.state = {
      Email: "",
      Password: "",
      errors: {},
      forgotPasswordOpen: false,
      showForgotPassword: false,
      showRegisterOpen: false,
      registerOpen: false,
    };
    this.onChange = this.onChange.bind(this);
    this.onSubmit = this.onSubmit.bind(this);
    this.toggleForgotPassword = this.toggleForgotPassword.bind(this);
    this.toggleRegister = this.toggleRegister.bind(this);
  }

  componentDidUpdate(prevProps) {
    if (!prevProps.auth.isAuthenticated && this.props.auth.isAuthenticated) {
      this.props.onClose();
      this.setState({
        forgotPasswordOpen: false,
        showForgotPassword: false,
        showRegisterOpen: false,
        registerOpen: false,
        errors: {}
      });
    }
    if (this.props.errors !== prevProps.errors) {
      this.setState({ errors: this.props.errors });
    }
  }

  toggleForgotPassword() {
    this.setState(prevState => ({
      showForgotPassword: !prevState.showForgotPassword
    }));
  }


  toggleRegister() {
    this.setState(prevState => ({
      showRegisterOpen: !prevState.showRegisterOpen
    }));
  }

  onChange(e) {
    this.setState({ [e.target.name]: e.target.value });
  }
  
  onSubmit(e) {
    e.preventDefault();
    const userData = {
      Email: this.state.Email,
      Password: this.state.Password
    };
    this.props.loginUser(userData);
  }

  handleResendVerification() {
    this.props.resendVerification({ Email: this.state.Email });
  }

  render() {
    const { open, onClose, t } = this.props;
    const { errors, showForgotPassword, showRegisterOpen } = this.state;
    const { resendStatus, resendStatusMSG } = this.props.auth;
    // Keyed on the server's error code, not its text: the message is in the
    // request's language (see Node/Utils/i18n.js), so matching English words
    // missed it in Chinese mode.
    const needsVerification = errors.code === "EMAIL_NOT_VERIFIED";

    return (
      <>
      <Dialog
        open={open && !showForgotPassword && !showRegisterOpen}
        onClose={onClose}
        maxWidth="xs"
        fullWidth
        className="login-modal"
      >
        <div className="modal-header">
          <IconButton className="close-btn" onClick={onClose}>
            <CloseIcon />
          </IconButton>
          <img src={TBSLogo} alt={t('common.logoAlt')} className="modal-logo" />
          <Typography variant="h5" className="modal-title">{t('auth.login.title')}</Typography>
        </div>

        <DialogContent className="modal-content">
          <form onSubmit={this.onSubmit} className="login-form">
            <TextFieldGroup
              placeholder={t('auth.login.email')}
              name="Email"
              type="email"
              value={this.state.Email}
              onChange={this.onChange}
              error={errors.Email}
              className="form-input"
            />
            <TextFieldGroup
              placeholder={t('auth.login.password')}
              name="Password"
              type="password"
              value={this.state.Password}
              onChange={this.onChange}
              error={errors.Password}
              className="form-input"
            />
            <Button
              fullWidth
              variant="contained"
              type="submit"
              className="submit-btn"
            >
              {t('auth.login.submit')}
            </Button>
          </form>

          {needsVerification && (
            resendStatus
              ? <Typography variant="body2" className="link">{resendStatusMSG}</Typography>
              : <button type="button"
                  className="link-button"
                  onClick={(e) => {
                    e.preventDefault();
                    this.handleResendVerification();
                  }}
                >
                  {t('auth.login.resendVerification')}
                </button>
          )}

          <Divider className="login-modal-divider">{t('auth.login.or')}</Divider>

          <div className="social-logins">
            <Button
              fullWidth
              variant="outlined"
              className="social-btn google"
              startIcon={<GoogleIcon />}
            >
              {t('auth.login.continueGoogle')}
            </Button>
            <Button
              fullWidth
              variant="outlined"
              className="social-btn wechat"
              startIcon={<WechatIcon />}
            >
              {t('auth.login.continueWechat')}
            </Button>
          </div>

          <div className="other-footer-links">
            <button type="button"
              className="link-button"
              onClick={(e) => {
                e.preventDefault();
                this.toggleForgotPassword();
              }}
            >
              {t('auth.login.forgotPassword')}
            </button>
            <button type="button"
              className="link-button"
              onClick={(e) => {
                e.preventDefault();
                this.toggleRegister();
              }}
            >
              {t('auth.login.noAccount')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Forgot Password Modal */}
       <ForgotPasswordModal
          open={showForgotPassword}
          onClose={() => {
            this.toggleForgotPassword();
            onClose();
          }}
          returnToLoginClick={() => {
            this.toggleForgotPassword();
            this.setState({ errors: {} });
            // If you need to reopen login modal:
            if (!open) onClose(); 
          }}
          registrationClick={() => {
            this.toggleRegister();
            if(!open) onClose();
          }}
        />
        {/* Register Modal */}
        <RegisterModal
          open={showRegisterOpen}
          onClose={() => {
            this.toggleRegister();
            onClose();
          }}
          returnToLoginClick={() => {
            this.toggleRegister();
            // If you need to reopen login modal:
            if (!open) onClose(); 
          }}
          navigate={this.props.navigate}
        />
      </>
    );
  }
}

LoginModal.propTypes = {
  loginUser: PropTypes.func.isRequired,
  resendVerification: PropTypes.func.isRequired,
  auth: PropTypes.object.isRequired,
  errors: PropTypes.object.isRequired,
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired
};

const mapStateToProps = state => ({
  auth: state.auth,
  errors: state.errors
});

export default connect(
  mapStateToProps,
  { loginUser, resendVerification }
)(withTranslation()(LoginModal));