# Workforce360 architecture

React and Vite serve the role-specific interface. Express enforces authentication and authorization, and MongoDB stores the records. Attendance uses Asia/Colombo business dates and UTC timestamps.

## Access matrix

| Capability | Employee | Branch manager | Administrator |
|---|---|---|---|
| Accounts | Own profile | Own profile | Approve and maintain accounts |
| Attendance | Server-timed check-in and check-out, own absence and reason | Branch review with read-only timestamps | Company-wide visibility and audited corrections |
| Tasks | Own assigned and personal work, submissions and revisions | Review authorized submissions | Manage official definitions and monitor work |
| Ratings | Own results | Rate submissions and add evaluations | System-wide monitoring and export |

## Storage and workflows

Employees and managers reference a branch. Their job title is optional. Each attendance record stores its originating branch and has a unique employee and business date pair. A separate reason record keeps reason text and its own review. Official tasks reference their author and branch, and assignments keep employee-specific state. Submissions retain immutable versions for each assignment or personal task. Ratings reference submissions with a unique constraint, and periodic evaluations remain separate from task ratings. Sessions and password reset tokens have expiry indexes. Notifications, complaints and correction logs keep their recipient, branch or actor.

Implementation sequence began with models and account approval, followed by attendance and centralized visibility, task assignment and versioned reviews, then evaluation, reports and localized interface work. See [API](API.md) for route definitions and pilot checks.
