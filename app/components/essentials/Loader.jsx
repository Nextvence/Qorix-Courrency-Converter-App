export default function Loader({
    text = "Loading...",
    size = "large"
}) {
    return (
        <div style={{ position: "fixed", zIndex: 1000, inset: "0", height: "100vh", width: "100%", display: "flex", justifyContent: "center", alignItems: "center", gap: "5px", flexDirection: "column", background: "white" }}>
            <s-spinner accessibilityLabel={text} size={size}></s-spinner>
            <s-text>{text}</s-text>
        </div>
    )
}
