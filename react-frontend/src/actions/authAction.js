import i18n from "../i18n";
import errorPayload from "../utils/errorPayload";
import {
    AUTH_ERRORS,
    SET_CURRENT_USER,
    GET_PROFILE_INFO,
    PROFILE_LOADING,
    FORGET_STATUS,
    RESET_STATUS,
    CREATE_STATUS,
    RESET_CREATE_STATUS,
    RESET_FORGET_STATUS,
    RESET_RESET_STATUS,
    GET_ERRORS,
    RESET_ERRORS,
    REGISTER_PENDING_VERIFICATION,
    RESET_REGISTER_PENDING,
    VERIFY_STATUS,
    RESET_VERIFY_STATUS,
    RESEND_VERIFICATION_STATUS,
    RESET_RESEND_VERIFICATION_STATUS
     } from "./types";
import axios from "axios";
import setAuthToken from "../utils/setAuthToken";
import { jwtDecode } from "jwt-decode";

// Registration
//
export const registerUser = (userData) => dispatch => {
    axios
        .post("/auth/register", userData)
        .then(res => {
            // Registration no longer auto-logs the user in — the account is
            // unverified until they click the link emailed to them.
            dispatch({
                type: REGISTER_PENDING_VERIFICATION,
                payload: res.data.message
            });
        })
        .catch(err => {
            dispatch({
                type: AUTH_ERRORS,
            });
            dispatch({
                type: GET_ERRORS,
                payload: errorPayload(err)
            });
        }
        );
};

// Reset the "check your email" registration notice
export const resetRegisterPending = () => {
    return {
        type: RESET_REGISTER_PENDING
    };
};

// Verify email via the token from the emailed link
export const verifyEmailToken = VerificationToken => dispatch => {
    axios
        .put("/auth/verify-email", { VerificationToken })
        .then(res => {
            dispatch({
                type: VERIFY_STATUS,
                payload: {
                    verifyStatus: res.data.verifyStatus,
                    verifyStatusCode: res.data.code,
                    statusmsg: res.data.statusmsg
                }
            });
        })
        .catch(err => {
            dispatch({
                type: VERIFY_STATUS,
                payload: {
                    verifyStatus: false,
                    verifyStatusCode: err.response && err.response.data ? err.response.data.code : "error",
                    statusmsg: err.response && err.response.data ? err.response.data.statusmsg : i18n.t("errors.generic")
                }
            });
        });
};

export const resetVerifyStatus = () => {
    return {
        type: RESET_VERIFY_STATUS
    };
};

// Resend the verification email
export const resendVerification = userEmail => dispatch => {
    axios
        .post("/auth/resend-verification", userEmail)
        .then(res => {
            dispatch({
                type: RESEND_VERIFICATION_STATUS,
                payload: {
                    resendStatus: res.data.resendStatus,
                    statusmsg: res.data.statusmsg
                }
            });
        })
        .catch(err => {
            dispatch({
                type: AUTH_ERRORS
            });
            dispatch({
                type: GET_ERRORS,
                payload: errorPayload(err)
            });
        });
};

export const resetResendVerificationStatus = () => {
    return {
        type: RESET_RESEND_VERIFICATION_STATUS
    };
};

// Login - get user token
// 
export const loginUser = userData => dispatch => {
    axios
        .post("/auth/login", userData)
        .then(res => {
            const{ AccessToken, RefreshToken, Email } = res.data;
            localStorage.setItem("AccessToken", AccessToken);
            localStorage.setItem("RefreshToken", RefreshToken);
            setAuthToken(AccessToken);
            const decoded = jwtDecode(AccessToken);
            let credentialDecoded = {
                UserID: decoded.UserID,
                Email: Email,
                FirstName: decoded.FirstName,
                LastName: decoded.LastName,
            };

            dispatch(setCurrentUser(credentialDecoded));
        })
        .catch(err => {
            dispatch({
                type: AUTH_ERRORS
            });
            dispatch({
                type: GET_ERRORS,
                payload: errorPayload(err)
            });
        });
};

// Get User's email and firstname
export const getProfileInfo = () => dispatch => {
    dispatch(setProfileLoading());
    axios
      .get("/auth/current")
      .then(res => {
        const { AccessToken, RefreshToken, Email, FirstName, LastName, Phone, UserID } = res.data;
        localStorage.setItem("AccessToken", AccessToken);
        localStorage.setItem("RefreshToken", RefreshToken);
        setAuthToken(AccessToken);
        let decoded = {
            Email: Email,
            FirstName: FirstName,
            LastName: LastName,
            Phone: Phone,
            UserID: UserID
        }
        dispatch(setCurrentUser(decoded));
      })
      .catch(err => {
        dispatch({
            type: AUTH_ERRORS
        });
        dispatch({
            type: GET_ERRORS,
            payload: errorPayload(err)
        });
      });
};

// Update profile info (FirstName/LastName/Phone) — see the profile page.
// Returns the axios promise (unlike most actions in this file) so the
// calling component can drive its own saving/saved/error UI state off it,
// same pattern tripAction.js's saveTrip()/generateItinerary() already use.
export const updateProfile = (profileData) => dispatch => {
    return axios
        .put("/auth/profile", profileData)
        .then(res => {
            dispatch(setCurrentUser(res.data));
            return res.data;
        })
        .catch(err => {
            dispatch({
                type: GET_ERRORS,
                payload: errorPayload(err)
            });
            throw err;
        });
};

// Forgot password
export const forgotPassword = userEmail => dispatch => {
    axios
      .put("/auth/forgot-password", userEmail)
      .then(res => {
        let forgetStatus = {
            forgetStatus: res.data.forgetStatus,
            statusmsg: res.data.statusmsg
        }
        dispatch({
            type: FORGET_STATUS,
            payload: forgetStatus
        })
      })
      .catch(err => {
        // The rate limiter (429) answers in the same shape as a normal
        // reply, so show its message where the modal shows the status.
        const data = err.response && err.response.data;
        if (data && data.statusmsg) {
            dispatch({ type: FORGET_STATUS, payload: { forgetStatus: false, statusmsg: data.statusmsg } });
            return;
        }
        dispatch({
            type: AUTH_ERRORS
        });
        dispatch({
            type: GET_ERRORS,
            payload: errorPayload(err)
        });
      });
}

// Reset Password
export const resetPassword = newCredential => dispatch => {
    axios
      .put("/auth/reset-password", newCredential)
      .then(res =>{
        let reset = {
            resetStatus: res.data.resetStatus,
            statusmsg: res.data.statusmsg
        }
        dispatch({
            type: RESET_STATUS,
            payload: reset
        })
        
      })
      .catch(err => {
        dispatch({
            type: AUTH_ERRORS
        });
        dispatch({
            type: GET_ERRORS,
            payload: errorPayload(err)
        });
    });
}

// Create Password
export const createPassword = newCredential => dispatch => {
    axios
      .put("/auth/create-password", newCredential)
      .then(res =>{
        let create = {
            createStatus: res.data.createStatus,
            statusmsg: res.data.statusmsg
        }
        dispatch({
            type: CREATE_STATUS,
            payload: create
        })
      })
      .catch(err => {
        dispatch({
            type: AUTH_ERRORS
        });
        dispatch({
            type: GET_ERRORS,
            payload: errorPayload(err)
        });
    });
}

// Profile loading
export const setProfileLoading = () => {
    return {
      type: PROFILE_LOADING
    };
};

// Reset Forget Status
export const resetForgetStatus = () => {
    return {
        type: RESET_FORGET_STATUS
    };
};

// Reset Reset Status
export const resetResetStatus = () => {
    return {
        type: RESET_RESET_STATUS
    }
}

// Reset Create Status
export const resetCreateStatus = () => {
    return {
        type: RESET_CREATE_STATUS
    }
}

// Set logged in user
//
export const setCurrentUser = decoded => {
    return{
        type: SET_CURRENT_USER,
        payload: decoded
    };
};

// Log user out
//
export const logoutUser = () => dispatch => {
    localStorage.removeItem("AccessToken");
    localStorage.removeItem("RefreshToken");
    setAuthToken(false);
    dispatch(setCurrentUser({}));
};

export const resetErrors = status => {
    return {
        type : RESET_ERRORS,
    };
};