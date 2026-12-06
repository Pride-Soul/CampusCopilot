import { Component, type ReactNode } from 'react';

interface Props {
  fallback?: string;
  children: ReactNode;
}

/** 单个模块出错只影响它自己（SPEC 10.3），不影响整页 */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <div className="m3-widget m3-error-card">{this.props.fallback ?? '该模块暂不可用'}</div>;
    }
    return this.props.children;
  }
}
