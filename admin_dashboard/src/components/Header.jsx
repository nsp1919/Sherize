import './Header.css';

const Header = ({ title, subtitle, actions }) => {
    return (
        <header className="page-header">
            <div className="header-titles">
                <h1>{title}</h1>
                {subtitle && <p className="subtitle">{subtitle}</p>}
            </div>
            {actions && (
                <div className="header-actions">
                    {actions}
                </div>
            )}
        </header>
    );
};

export default Header;
