/** @type {import('tailwindcss').Config} */
module.exports = {
	content: ["./src/**/*.{js,jsx,ts,tsx}"],
	theme: {
		extend: {
			colors: {
				"slate-main": "#212B3C",
				natpower: {
					900: "#134e4a",
					600: "#0891b2",
				},
			},
		},
	},
	plugins: [],
};
