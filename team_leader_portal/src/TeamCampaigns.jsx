import { useState } from 'react'
import TaskManagement from './pages/TaskManagement'
import campaignStyles from './styles/campaigns.css?inline'

const scopedStyles = `@scope (.super-admin-campaigns) {
  ${campaignStyles.replace(':root', ':scope').replace(/\bbody\s*\{/g, ':scope {')}
  :scope { min-width: 0; width: 100%; }
  h1, h2 { letter-spacing: 0; }
}`

export default function TeamCampaigns({ workers }) {
  const [container, setContainer] = useState(null)
  return <div className="super-admin-campaigns" ref={setContainer}>
    <style>{scopedStyles}</style>
    {container && <TaskManagement teamLeader employees={workers} portalTarget={container} />}
  </div>
}