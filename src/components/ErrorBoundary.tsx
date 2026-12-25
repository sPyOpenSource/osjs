import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught an uncaught error:", error, errorInfo);
  }

  public handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full min-h-[300px] flex flex-col items-center justify-center bg-[#0c0c0e] text-white p-6 text-center select-none">
          <div className="w-14 h-14 rounded-full bg-red-950/60 border border-red-500/40 flex items-center justify-center mb-4 text-red-400">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black uppercase tracking-wider font-mono text-red-400 mb-1">
            {this.props.fallbackTitle || "Visual Simulation Recovered"}
          </h2>
          <p className="text-xs font-mono text-gray-400 max-w-md mb-5 leading-relaxed">
            The graphics pipeline encountered a WebGL state exception and was safely caught. Click below to re-initialize the simulation.
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="px-5 py-2.5 bg-yellow-500 hover:bg-yellow-400 text-black font-black font-mono text-xs uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-2 shadow-[0_0_15px_rgba(234,179,8,0.25)]"
          >
            <RotateCcw className="w-4 h-4" />
            Restart Simulation
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
