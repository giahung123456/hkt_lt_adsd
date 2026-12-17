import { useEffect, useState } from "react";
import {
  cancelStay,
  completeStay,
  createStay,
  fetchDailyReport,
  fetchHealth,
  fetchRescheduleHistory,
  fetchStays,
  rescheduleStay,
} from "./api/staysApi";

const INITIAL_FORM = {
  petName: "",
  ownerName: "",
  kennelType: "SMALL",
  checkInDate: "2026-12-24",
  nights: 2,
};

export default function App() {
  const [today, setToday] = useState("...");
  const [stays, setStays] = useState([]);
  const [form, setForm] = useState(INITIAL_FORM);
  const [statusFilter, setStatusFilter] = useState("");
  const [petNameFilter, setPetNameFilter] = useState("");
  const [banner, setBanner] = useState(null);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [completeTarget, setCompleteTarget] = useState(null);
  const [loyaltyCode, setLoyaltyCode] = useState("");
  const [historyTarget, setHistoryTarget] = useState(null);
  const [historyLogs, setHistoryLogs] = useState([]);
  const [reportDate, setReportDate] = useState("2026-12-20");
  const [dailyReport, setDailyReport] = useState(null);

  async function refreshList(nextStatus = statusFilter, nextPetName = petNameFilter) {
    try {
      const [healthData, staysData] = await Promise.all([
        fetchHealth(),
        fetchStays({ status: nextStatus, petName: nextPetName }),
      ]);
      setToday(healthData.today);
      setStays(staysData.stays);
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  async function loadReport(targetDate = reportDate) {
    try {
      const data = await fetchDailyReport(targetDate);
      setDailyReport(data);
    } catch (err) {
      setDailyReport(null);
      setBanner({ type: "err", text: err.message });
    }
  }

  useEffect(() => {
    refreshList();
    loadReport("2026-12-20");
  }, []);

  async function handleCreate(event) {
    event.preventDefault();
    try {
      const data = await createStay({ ...form, nights: Number(form.nights) });
      setBanner({ type: "ok", text: `Đã tạo đơn #${data.stay.id}` });
      setForm(INITIAL_FORM);
      await refreshList();
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  async function handleCancel(stayId) {
    try {
      const data = await cancelStay(stayId);
      setBanner({ type: "ok", text: `Đã huỷ đơn #${data.stay.id}` });
      await refreshList();
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  function openReschedule(stay) {
    setRescheduleTarget(stay);
    setRescheduleDate(stay.checkInDate);
  }

  async function handleRescheduleSubmit(event) {
    event.preventDefault();
    if (!rescheduleTarget) return;
    try {
      const data = await rescheduleStay(rescheduleTarget.id, rescheduleDate);
      setBanner({
        type: "ok",
        text: `Đã đổi ngày đơn #${data.stay.id} sang ${data.stay.checkInDate} (phí: ${data.fee.toLocaleString("vi-VN")} VND)`,
      });
      setHistoryTarget(data.stay);
      setHistoryLogs(data.history || []);
      setRescheduleTarget(null);
      await refreshList();
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  async function handleViewHistory(stay) {
    try {
      const data = await fetchRescheduleHistory(stay.id);
      setHistoryTarget(stay);
      setHistoryLogs(data.history || []);
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  function openComplete(stay) {
    setCompleteTarget(stay);
    setLoyaltyCode("");
  }

  async function handleCompleteSubmit(event) {
    event.preventDefault();
    if (!completeTarget) return;
    try {
      const data = await completeStay(completeTarget.id, loyaltyCode);
      setBanner({
        type: "ok",
        text: `Đã hoàn tất đơn #${data.stay.id} — Giảm: ${data.stay.discount.toLocaleString("vi-VN")} VND, Thực thu: ${data.stay.finalAmount.toLocaleString("vi-VN")} VND`,
      });
      setCompleteTarget(null);
      setLoyaltyCode("");
      await refreshList();
      if (reportDate) {
        await loadReport(reportDate);
      }
    } catch (err) {
      setBanner({ type: "err", text: err.message });
    }
  }

  async function handleReportSubmit(event) {
    event.preventDefault();
    await loadReport(reportDate);
  }

  return (
    <div>
      <h1>PawCare - Quản lý lịch lưu trú thú cưng</h1>
      <div className="meta">Ngày hệ thống (TODAY): {today}</div>

      {banner && <div className={`banner ${banner.type}`}>{banner.text}</div>}

      <div className="card">
        <h3>Tạo đơn lưu trú mới</h3>
        <form className="form-grid" onSubmit={handleCreate}>
          <input
            placeholder="Tên thú cưng"
            value={form.petName}
            onChange={(e) => setForm({ ...form, petName: e.target.value })}
            required
          />
          <input
            placeholder="Tên chủ nuôi"
            value={form.ownerName}
            onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
            required
          />
          <select
            value={form.kennelType}
            onChange={(e) => setForm({ ...form, kennelType: e.target.value })}
          >
            <option value="SMALL">Chuồng SMALL (200.000/đêm)</option>
            <option value="LARGE">Chuồng LARGE (250.000/đêm)</option>
          </select>
          <input
            type="date"
            value={form.checkInDate}
            onChange={(e) => setForm({ ...form, checkInDate: e.target.value })}
            required
          />
          <input
            type="number"
            min="1"
            max="30"
            value={form.nights}
            onChange={(e) => setForm({ ...form, nights: e.target.value })}
            required
          />
          <button type="submit">Đặt lịch</button>
        </form>
      </div>

      <div className="card">
        <h3>Danh sách đơn lưu trú</h3>
        <form
          className="filter-row"
          onSubmit={(e) => {
            e.preventDefault();
            refreshList(statusFilter, petNameFilter);
          }}
        >
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            <option value="BOOKED">BOOKED</option>
            <option value="CANCELLED">CANCELLED</option>
            <option value="COMPLETED">COMPLETED</option>
          </select>
          <input
            placeholder="Tìm theo tên thú cưng..."
            value={petNameFilter}
            onChange={(e) => setPetNameFilter(e.target.value)}
          />
          <button type="submit">Lọc</button>
        </form>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Thú cưng</th>
                <th>Chủ nuôi</th>
                <th>Chuồng</th>
                <th>Ngày nhận</th>
                <th>Đêm</th>
                <th>Tiền chuồng</th>
                <th>Phí đổi</th>
                <th>Đổi</th>
                <th>Giảm giá</th>
                <th>Thực thu</th>
                <th>Ngày hoàn tất</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {stays.map((stay) => (
                <tr key={stay.id}>
                  <td>{stay.id}</td>
                  <td>{stay.petName}</td>
                  <td>{stay.ownerName}</td>
                  <td>{stay.kennelType}</td>
                  <td>{stay.checkInDate}</td>
                  <td>{stay.nights}</td>
                  <td>{stay.totalPrice.toLocaleString("vi-VN")}</td>
                  <td>{(stay.totalFee || 0).toLocaleString("vi-VN")}</td>
                  <td>{stay.rescheduleCount || 0}</td>
                  <td>{(stay.discount || 0).toLocaleString("vi-VN")}</td>
                  <td>{(stay.finalAmount || 0).toLocaleString("vi-VN")}</td>
                  <td>{stay.completedDate || "-"}</td>
                  <td>{stay.status}</td>
                  <td className="actions-cell">
                    {stay.status === "BOOKED" && (
                      <>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => openReschedule(stay)}
                        >
                          Đổi ngày
                        </button>
                        <button
                          type="button"
                          className="success"
                          onClick={() => openComplete(stay)}
                        >
                          Hoàn tất
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleCancel(stay.id)}
                        >
                          Huỷ
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => handleViewHistory(stay)}
                    >
                      Lịch sử
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {completeTarget && (
        <div className="card">
          <h3>
            Hoàn tất đơn — Đơn #{completeTarget.id} ({completeTarget.petName}, {completeTarget.nights} đêm)
          </h3>
          <form className="inline-form" onSubmit={handleCompleteSubmit}>
            <input
              placeholder="Mã ưu đãi (tùy chọn, VD: PAW10)"
              value={loyaltyCode}
              onChange={(e) => setLoyaltyCode(e.target.value)}
            />
            <button type="submit" className="success">
              Xác nhận hoàn tất
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setCompleteTarget(null)}
            >
              Đóng
            </button>
          </form>
        </div>
      )}

      {rescheduleTarget && (
        <div className="card">
          <h3>
            Đổi ngày nhận chuồng — Đơn #{rescheduleTarget.id} ({rescheduleTarget.petName})
          </h3>
          <form className="inline-form" onSubmit={handleRescheduleSubmit}>
            <label>
              Ngày cũ: <strong>{rescheduleTarget.checkInDate}</strong>
            </label>
            <input
              type="date"
              value={rescheduleDate}
              onChange={(e) => setRescheduleDate(e.target.value)}
              required
            />
            <button type="submit">Xác nhận đổi ngày</button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRescheduleTarget(null)}
            >
              Đóng
            </button>
          </form>
        </div>
      )}

      {historyTarget && (
        <div className="card">
          <div className="card-header">
            <h3>
              Lịch sử đổi lịch — Đơn #{historyTarget.id} ({historyTarget.petName})
            </h3>
            <button
              type="button"
              className="secondary"
              onClick={() => setHistoryTarget(null)}
            >
              Đóng
            </button>
          </div>
          {historyLogs.length === 0 ? (
            <p className="muted">Chưa có lịch sử đổi lịch nào được lưu.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Ngày cũ</th>
                  <th>Ngày mới</th>
                  <th>Báo trước (ngày)</th>
                  <th>Phí đổi (VND)</th>
                  <th>Ngày thực hiện</th>
                </tr>
              </thead>
              <tbody>
                {historyLogs.map((log) => (
                  <tr key={log.id}>
                    <td>{log.id}</td>
                    <td>{log.oldDate}</td>
                    <td>{log.newDate}</td>
                    <td>{log.daysBefore}</td>
                    <td>{log.fee.toLocaleString("vi-VN")}</td>
                    <td>{log.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h3>Báo cáo công suất &amp; doanh thu theo ngày</h3>
        <form className="inline-form" onSubmit={handleReportSubmit}>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
          />
          <button type="submit">Xem báo cáo</button>
        </form>

        {dailyReport && (
          <div className="report-grid">
            <div className="report-box">
              <h4>Công suất ngày {dailyReport.date}</h4>
              <p>
                Chuồng SMALL: <strong>{dailyReport.capacity.small.booked}</strong> /{" "}
                {dailyReport.capacity.maxPerType} đã đặt (còn trống:{" "}
                <strong>{dailyReport.capacity.small.available}</strong>)
              </p>
              <p>
                Chuồng LARGE: <strong>{dailyReport.capacity.large.booked}</strong> /{" "}
                {dailyReport.capacity.maxPerType} đã đặt (còn trống:{" "}
                <strong>{dailyReport.capacity.large.available}</strong>)
              </p>
            </div>
            <div className="report-box">
              <h4>Doanh thu hoàn tất ngày {dailyReport.date}</h4>
              <p>
                Số đơn hoàn tất: <strong>{dailyReport.revenue.completedCount}</strong>
              </p>
              <p>
                Tổng tiền chuồng:{" "}
                <strong>{dailyReport.revenue.totalPrice.toLocaleString("vi-VN")} VND</strong>
              </p>
              <p>
                Tổng phí đổi lịch:{" "}
                <strong>{dailyReport.revenue.totalFee.toLocaleString("vi-VN")} VND</strong>
              </p>
              <p>
                Tổng giảm giá:{" "}
                <strong>{dailyReport.revenue.totalDiscount.toLocaleString("vi-VN")} VND</strong>
              </p>
              <p>
                Tổng thực thu:{" "}
                <strong>{dailyReport.revenue.totalFinalAmount.toLocaleString("vi-VN")} VND</strong>
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
