/** PowerOS shared design tokens. Every app: presets: [require("../../packages/ui/tailwind-preset.cjs")] */
const navy = { 50:"#EEF3F8",100:"#D5E3F0",200:"#AFC7E0",300:"#7FA3C9",400:"#4C77A6",500:"#2A5784",600:"#1B456F",700:"#123659",800:"#0E2B4A",900:"#0A2240",950:"#061528" };
// PowerOS orange. `gold` is kept as an alias so existing classes follow the rebrand.
const orange = { 50:"#FFF4EC",100:"#FFE4D1",200:"#FFC9A3",300:"#FFA86E",400:"#FF8A3D",500:"#F26A21",600:"#C2490B",700:"#A33B09",800:"#8F360F",900:"#742F10" };
module.exports = {
  theme: { extend: {
    colors: { navy, gold: orange, brand: orange, canvas: "#F6F8FB",
      success: { DEFAULT:"#059669", soft:"#ECFDF5" }, warning: { DEFAULT:"#D97706", soft:"#FFFBEB" },
      danger: { DEFAULT:"#DC2626", soft:"#FEF2F2" }, info: { DEFAULT:"#2563EB", soft:"#EFF6FF" } },
    fontFamily: { sans:["var(--font-general-sans)","system-ui","sans-serif"], display:["var(--font-general-sans)","system-ui","sans-serif"] },
    boxShadow: { card:"0 1px 2px rgba(10,34,64,.05), 0 1px 3px rgba(10,34,64,.04)", pop:"0 12px 32px -8px rgba(10,34,64,.22)" },
    screens: { xs:"420px" },
    transitionDuration: { DEFAULT:"150ms" },
  } },
};
