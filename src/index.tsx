import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ErrorBoundary } from "react-error-boundary";
import App from "./app";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ErrorBoundary
        fallbackRender={({ error, resetErrorBoundary }) => (
          <div
            role="alert"
            style={{
              minHeight: "100vh",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              padding: 24,
              textAlign: "center",
            }}
          >
            <h2 style={{ fontSize: 18, fontWeight: 600 }}>页面出现异常</h2>
            <p
              style={{
                fontSize: 13,
                color: "#667",
                maxWidth: 480,
                whiteSpace: "pre-wrap",
              }}
            >
              {error instanceof Error ? error.message : String(error)}
            </p>
            <button
              type="button"
              onClick={resetErrorBoundary}
              style={{
                padding: "8px 16px",
                borderRadius: 8,
                border: "1px solid #ccc",
                background: "#fff",
                cursor: "pointer",
              }}
            >
              重试
            </button>
          </div>
        )}
      >
        <App />
      </ErrorBoundary>
    </BrowserRouter>
  </StrictMode>,
);
