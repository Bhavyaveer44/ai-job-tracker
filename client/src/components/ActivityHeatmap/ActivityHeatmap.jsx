import { appliedDate } from '../../utils/applications';
import './ActivityHeatmap.css';

const DAY_MS = 24 * 60 * 60 * 1000;
const LEVEL_COLORS = [
  'rgba(255, 255, 255, 0.06)',
  '#312e81',
  '#4338ca',
  '#6366f1',
  '#a5b4fc',
];

const toDateKey = (date) => date.toISOString().slice(0, 10);

function getActivity(jobs) {
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const firstDayUtc = todayUtc - 364 * DAY_MS;
  const activityByDate = new Map();

  jobs.forEach((job) => {
    const dateKey = appliedDate(job)?.slice(0, 10);
    if (dateKey) {
      activityByDate.set(dateKey, (activityByDate.get(dateKey) || 0) + 1);
    }
  });

  const days = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(firstDayUtc + index * DAY_MS);
    const key = toDateKey(date);
    return { key, count: activityByDate.get(key) || 0 };
  });

  let longestStreak = 0;
  let currentStreak = 0;
  days.forEach(({ count }) => {
    if (count > 0) {
      currentStreak += 1;
      longestStreak = Math.max(longestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  });

  return {
    days,
    total: days.reduce((sum, day) => sum + day.count, 0),
    activeDays: days.filter((day) => day.count > 0).length,
    longestStreak,
  };
}

function getLevel(count) {
  if (count === 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

function formatDay(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function ActivityHeatmap({ jobs }) {
  const activity = getActivity(jobs);
  const firstDate = new Date(`${activity.days[0].key}T00:00:00Z`);
  firstDate.setUTCDate(firstDate.getUTCDate() - firstDate.getUTCDay());
  const lastDayUtc = Date.parse(`${activity.days[activity.days.length - 1].key}T00:00:00Z`);
  const daysByKey = new Map(activity.days.map((day) => [day.key, day]));

  const weeks = [];
  for (let weekStart = firstDate.getTime(); weekStart <= lastDayUtc; weekStart += 7 * DAY_MS) {
    const week = Array.from({ length: 7 }, (_, dayIndex) => {
      const date = new Date(weekStart + dayIndex * DAY_MS);
      const key = toDateKey(date);
      return daysByKey.get(key);
    });
    weeks.push(week);
  }

  return (
    <section className="activity-card" aria-labelledby="activity-title">
      <div className="activity-header">
        <div>
          <h3 id="activity-title">Application activity</h3>
          <p className="activity-summary">
            <strong>{activity.total}</strong> applications in the last 12 months
          </p>
        </div>
        <div className="activity-stats" aria-label="Application activity statistics">
          <div>
            <strong>{activity.activeDays}</strong>
            <span>active days</span>
          </div>
          <div>
            <strong>{activity.longestStreak}</strong>
            <span>day streak</span>
          </div>
        </div>
      </div>

      <div className="activity-scroll">
        <div className="activity-calendar">
          <div className="activity-months" aria-hidden="true">
            {weeks.map((week, index) => {
              const firstOfMonth = week.find((day) => day && day.key.endsWith('-01'));
              return (
                <span key={index}>
                  {firstOfMonth
                    ? new Date(`${firstOfMonth.key}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
                    : ''}
                </span>
              );
            })}
          </div>
          <div className="activity-grid-wrap">
            <div className="activity-weekdays" aria-hidden="true">
              <span />
              <span>Mon</span>
              <span />
              <span>Wed</span>
              <span />
              <span>Fri</span>
              <span />
            </div>
            <div className="activity-grid" role="grid" aria-label="Job applications by day over the last 12 months">
              {weeks.map((week, weekIndex) => (
                <div className="activity-week" role="row" key={weekIndex}>
                  {week.map((day, dayIndex) => {
                    if (!day) {
                      return <span className="activity-cell activity-cell-empty" key={dayIndex} aria-hidden="true" />;
                    }

                    const countLabel = `${day.count} ${day.count === 1 ? 'application' : 'applications'}`;
                    const label = `${countLabel} on ${formatDay(day.key)}`;
                    return (
                      <span
                        className="activity-cell"
                        role="gridcell"
                        key={day.key}
                        title={label}
                        aria-label={label}
                        style={{ backgroundColor: LEVEL_COLORS[getLevel(day.count)] }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="activity-legend" aria-label="Fewer to more applications">
        <span>Less</span>
        {LEVEL_COLORS.map((color, index) => (
          <span className="activity-cell" key={index} style={{ backgroundColor: color }} aria-hidden="true" />
        ))}
        <span>More</span>
      </div>
    </section>
  );
}
