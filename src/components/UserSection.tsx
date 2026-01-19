import { Menu, Transition } from "@headlessui/react";
import { BellIcon } from "@heroicons/react/16/solid";
import { ChevronDownIcon } from "@heroicons/react/24/outline";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Cookies from "js-cookie";
import { useAccount, useMsal } from "@azure/msal-react";

// Interface for storing user data
export interface UserData {
	name: string;
	initials: string;
}

export default function UserSection() {
	const { accounts, instance } = useMsal();
	const account = useAccount(accounts[0] || {});
	const [userName, setUserName] = useState<string>("");
	const [userInitials, setUserInitials] = useState<string>("");

	const navigate = useNavigate();

	// Helper function to calculate initials from a name
	const calculateInitials = (name: string): string => {
		const nameParts = name.split(" ");
		const firstLetter = nameParts[0].charAt(0);
		const secondLetterAfterSplit =
			nameParts.length > 1 ? nameParts[1].charAt(0) : "";
		return firstLetter + secondLetterAfterSplit;
	};

	// Helper function to store user data in localStorage
	const storeUserData = useCallback((name: string) => {
		if (!name) return;

		const userData: UserData = {
			name: name,
			initials: calculateInitials(name),
		};

		try {
			localStorage.setItem("userData", JSON.stringify(userData));
		} catch (error) {
			console.error("Error storing user data:", error);
		}
	}, []);

	// Helper function to retrieve user data from localStorage
	const retrieveUserData = (): UserData | null => {
		try {
			const storedData = localStorage.getItem("userData");
			return storedData ? JSON.parse(storedData) : null;
		} catch (error) {
			console.error("Error retrieving user data:", error);
			return null;
		}
	};

	useEffect(() => {
		if (account?.name) {
			setUserName(account.name.split(" ")[0]);
			setUserInitials(calculateInitials(account.name));
			storeUserData(account.name);
		} else if (Cookies.get("bearerToken")) {
			const userData = retrieveUserData();
			if (userData) {
				setUserName(userData.name.split(" ")[0]);
				setUserInitials(userData.initials);
			}

			const cachedAccounts = instance.getAllAccounts();
			if (cachedAccounts.length > 0 && cachedAccounts[0].name) {
				setUserName(cachedAccounts[0].name.split(" ")[0]);
				setUserInitials(calculateInitials(cachedAccounts[0].name));
				storeUserData(cachedAccounts[0].name);
			}
		}
	}, [account, instance, storeUserData]);

	const handleLogout = useCallback(() => {
		sessionStorage.clear();
		localStorage.removeItem("userData");
		Cookies.remove("user");
		Cookies.remove("bearerToken");
		localStorage.clear();
		const cookies = document.cookie.split(";");

		cookies.forEach((cookie) => {
			const eqPos = cookie.indexOf("=");
			const name = eqPos > -1 ? cookie.substr(0, eqPos).trim() : cookie.trim();
			if (name.startsWith("msal")) {
				document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
			}
		});

		navigate("/auth");
	}, [navigate]);

	return (
		<div className="flex items-center">
			<div className="relative">
				<BellIcon
					width={20}
					className="transition-all duration-300 ease-in-out cursor-pointer hover:scale-110 hover:animate-[wiggle_0.3s_ease-in-out_infinite]"
				/>
			</div>
			<div className="ml-4 flex items-center space-x-3">
				<div className="w-8 h-8 text-lg rounded-full bg-white text-black flex justify-center items-center p-1">
					<span className="flex flex-col items-center justify-center">
						{userInitials}
					</span>
				</div>
				{userName && <div className="text-base font-normal">{userName}</div>}
				<Menu as="div" className="relative inline-block text-left">
					<div>
						<Menu.Button className="inline-flex w-full justify-center rounded-md bg-transparent bg-opacity-20 px-2 py-2 text-sm font-medium text-white hover:bg-opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-opacity-75">
							<ChevronDownIcon width={18} aria-hidden="true" />
						</Menu.Button>
					</div>
					<Transition
						as={Fragment}
						enter="transition ease-out duration-100"
						enterFrom="transform opacity-0 scale-95"
						enterTo="transform opacity-100 scale-100"
						leave="transition ease-in duration-75"
						leaveFrom="transform opacity-100 scale-100"
						leaveTo="transform opacity-0 scale-95"
					>
						<Menu.Items className="absolute z-[3000] right-0 mt-2 w-32 origin-top-right divide-y divide-gray-100 rounded-md bg-slate-main shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none">
							<div className="px-1 py-1 ">
								<Menu.Item>
									{({ active }) => (
										<div
											className={`${
												active ? "bg-slate-main text-white cursor-pointer" : "text-white"
											} group flex w-full items-center rounded-md px-2 py-2 text-sm`}
											onClick={handleLogout}
										>
											Logout
										</div>
									)}
								</Menu.Item>
							</div>
						</Menu.Items>
					</Transition>
				</Menu>
			</div>
		</div>
	);
}
