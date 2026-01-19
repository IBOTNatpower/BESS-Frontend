import React, { useEffect, useRef, useState } from 'react';
import { useMsal } from '@azure/msal-react';
import { Navigate } from 'react-router-dom';
import Cookies from 'js-cookie';
import { loginRequest } from '../config/authConfig';

interface AuthGuardProps {
  children: React.ReactNode;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({ children }) => {
  const { instance, accounts } = useMsal();
  const [isLoading, setIsLoading] = useState(true);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const isAuthenticated = (): boolean => {
    return !!Cookies.get('bearerToken');
  };

  const acquireTokenSilently = async () => {
    if (accounts.length === 0) return;

    try {
      const tokenResponse = await instance.acquireTokenSilent({
        scopes: ["openid", "profile", "User.Read"],
        account: accounts[0],
        forceRefresh: true,
      });

      if (tokenResponse && tokenResponse.idToken) {
        Cookies.set("bearerToken", tokenResponse.idToken, {
          sameSite: "strict",
          secure: true,
        });

        // Also store user info
        Cookies.set("user", JSON.stringify(accounts[0]), { expires: 7 });
      }
    } catch (error) {
      console.error('Token refresh failed:', error);
      // On token refresh failure, clear cookies and redirect to login
      Cookies.remove('bearerToken');
      Cookies.remove('user');
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      try {
        // Handle redirect promise after login
        const response = await instance.handleRedirectPromise();

        if (response?.account && response.idToken) {
          // Store token after successful login
          Cookies.set("bearerToken", response.idToken, {
            sameSite: "strict",
            secure: true,
          });

          // Store user info
          Cookies.set("user", JSON.stringify(response.account), { expires: 7 });

          // Set active account
          instance.setActiveAccount(response.account);
        } else if (accounts.length > 0) {
          // If already logged in, ensure we have a valid token
          await acquireTokenSilently();
        }
      } catch (error) {
        console.error('Auth initialization error:', error);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();

    // Set up periodic token refresh (every 15 minutes)
    if (accounts.length > 0 && isAuthenticated()) {
      intervalRef.current = setInterval(() => {
        acquireTokenSilently();
      }, 15 * 60 * 1000); // 15 minutes
    }

    // Cleanup interval on unmount
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [instance, accounts]);

  // Show loading state while checking authentication
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-natpower-600"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  // Redirect to login if not authenticated
  if (!isAuthenticated()) {
    return <Navigate to="/auth" replace />;
  }

  // Render protected content
  return <>{children}</>;
};
