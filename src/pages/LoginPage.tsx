import React, { useEffect } from "react";
import { useMsal } from "@azure/msal-react";
import { useNavigate } from "react-router-dom";
import { BatteryCharging } from "lucide-react";
import Cookies from "js-cookie";
import { loginRequest } from "../config/authConfig";

export const LoginPage: React.FC = () => {
	const { instance } = useMsal();
	const navigate = useNavigate();

	// Check if already authenticated
	useEffect(() => {
		const token = Cookies.get("bearerToken");
		if (token) {
			// Already authenticated, redirect to app
			navigate("/app/step4/dashboard", { replace: true });
		}
	}, [navigate]);

	const handleLogin = async () => {
		try {
			await instance.loginRedirect(loginRequest);
		} catch (error) {
			console.error("Login error:", error);
		}
	};

	return (
		<div className="min-h-screen bg-[#f0f2f5] flex flex-col items-center justify-center p-4 relative overflow-hidden">
			{/* Background Decor */}
			<div className="absolute top-0 left-0 w-full h-1/2 bg-slate-main skew-y-3 transform -translate-y-20 z-0"></div>

			<div className="bg-white p-8 rounded shadow-lg w-full max-w-md z-10 text-center">
				<div className="flex justify-center mb-6">
					<div className="w-12 h-12 bg-slate-main rounded-lg flex items-center justify-center shadow-lg">
						<BatteryCharging className="text-white w-7 h-7" />
					</div>
				</div>

				<h2 className="text-2xl font-semibold text-slate-800 mb-2">
					NatPower BESS Designer
				</h2>
				<p className="text-slate-500 mb-8">Sign in to access your projects</p>

				<button
					onClick={handleLogin}
					className="w-full border border-[#8c8c8c] hover:bg-slate-50 text-slate-700 font-medium py-2 px-4 rounded-none flex items-center justify-center gap-3 transition-colors shadow-sm"
				>
					<img
						src="https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg"
						alt="Microsoft"
						className="w-5 h-5"
					/>
					Sign in with Microsoft
				</button>

				<div className="mt-8 text-xs text-slate-400">
					&copy; 2024 NatPower. All rights reserved. <br />
					Secure Port Energy Management System
				</div>
			</div>
		</div>
	);
};
