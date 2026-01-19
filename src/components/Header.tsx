import React from "react";
import { useMsal } from "@azure/msal-react";
import { Link, useNavigate } from "react-router-dom";
import Cookies from "js-cookie";
import { LogOut } from "lucide-react";
import UserSection from "./UserSection";

export const Header: React.FC = () => {
	const { instance, accounts } = useMsal();
	const navigate = useNavigate();
	const account = accounts[0];

	const handleLogout = () => {
		// Clear all storage
		sessionStorage.clear();
		localStorage.clear();
		Cookies.remove("user");
		Cookies.remove("bearerToken");

		// Clear MSAL-specific cookies
		const cookies = document.cookie.split(";");
		cookies.forEach((cookie) => {
			const eqPos = cookie.indexOf("=");
			const name = eqPos > -1 ? cookie.substr(0, eqPos).trim() : cookie.trim();
			if (name.startsWith("msal")) {
				document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
			}
		});

		navigate("/auth");
	};

	const getFirstName = () => {
		if (account?.name) {
			return account.name.split(" ")[0];
		}
		return "User";
	};

	return (
		<header className="sticky top-0 z-50 w-full min-h-[60px] bg-slate-main text-white text-2xl font-semibold px-10 py-3 flex justify-between items-center">
			<div className="flex-shrink-0">
				<Link className="text-white" to="/home" title="Home">
					<img
						src="/Natpower_Marine.png"
						alt="Natpower Marine Logo"
						className="h-[50px] object-contain"
					/>
				</Link>
			</div>
			<div className="flex items-center font-normal text-base !text-white">
				{/* <Link className="ml-8" to="/home" title="home">
	  Home
	</Link>
	<Link className="ml-8" to="/map" title="Map">
	  Map
	</Link> */}
			</div>

			<div>
				<UserSection />
			</div>
		</header>
	);
};
