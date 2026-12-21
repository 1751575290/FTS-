import { Button, type ButtonProps } from 'antd';
import { useHref, useLinkClickHandler, type To } from 'react-router-dom';

// A real Ant Design button with router navigation and normal new-tab behavior.
export function RouteButton({ to, ...props }: Omit<ButtonProps, 'href' | 'onClick'> & { to: To }) {
  const href = useHref(to);
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to, { target: props.target });
  return <Button {...props} href={href} onClick={onClick} />;
}
