import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Bot,
  X,
  Send,
  Sparkles,
  Minimize2,
  Maximize2,
  RotateCcw,
  User,
  History,
  Trash2,
  MessageSquarePlus,
  ChevronLeft,
} from 'lucide-react';
import { askAIAgent } from '../../services/aiApi';
import { useAuthStore } from '../../store/authStore';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  time: string;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

// Chuyển định dạng **in đậm** sang chữ đậm và loại bỏ toàn bộ ký tự ** thừa để hiển thị gọn đẹp
function renderCleanMessageText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part.replace(/\*\*/g, '')}</React.Fragment>;
  });
}

function getStorageKey(userKey: string) {
  return `visionhr_ai_chat_sessions_${userKey}`;
}

export default function FloatingAIAssistant() {
  const { user } = useAuthStore();
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const role = user?.role || 'employee';
  const userKey = String(user?.id || user?.email || 'guest');
  const storageKey = getStorageKey(userKey);

  const roleLabel =
    role === 'admin'
      ? 'Quản trị viên'
      : role === 'hr'
        ? 'Nhân sự (HR)'
        : role === 'manager'
          ? 'Trưởng phòng / Quản lý'
          : 'Nhân viên';

  const makeInitialMessage = useCallback(
    (): ChatMessage => ({
      id: 'init-' + Date.now(),
      role: 'assistant',
      text: `Xin chào ${user?.name || 'bạn'}! Tôi là Trợ lý Chat AI, luôn sẵn sàng hỗ trợ giải đáp thắc mắc về chấm công, nghỉ phép, hợp đồng và chế độ của bạn.`,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    }),
    [user?.name]
  );

  const makeEmptySession = useCallback(
    (): ChatSession => ({
      id: 's-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      title: 'Cuộc trò chuyện mới',
      updatedAt: new Date().toISOString(),
      messages: [makeInitialMessage()],
    }),
    [makeInitialMessage]
  );

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');

  // Tải lịch sử trò chuyện từ localStorage theo từng tài khoản
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSessions(parsed);
          setActiveSessionId(parsed[0].id);
          return;
        }
      }
    } catch {
      // Bỏ qua nếu dữ liệu lưu bị hỏng
    }
    const fresh = makeEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
  }, [storageKey, makeEmptySession]);

  // Tự động lưu lịch sử mỗi khi có thay đổi tin nhắn
  useEffect(() => {
    if (!activeSessionId || sessions.length === 0) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(sessions.slice(0, 30)));
    } catch {
      // Bỏ qua nếu bộ nhớ đầy
    }
  }, [sessions, activeSessionId, storageKey]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const messages = activeSession?.messages || [];

  // Cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    if (isOpen && !showHistory) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, showHistory]);

  // Danh sách gợi ý câu hỏi nhanh theo chức vụ
  const getSuggestions = () => {
    if (role === 'employee') {
      return [
        'Số ngày phép còn lại của tôi?',
        'Tháng này tôi đi làm mấy ngày công?',
        'Hợp đồng lao động của tôi còn hạn không?',
        'Lịch ca làm việc sắp tới của tôi?',
        'Khuôn mặt của tôi đã được đăng ký chưa?',
      ];
    }
    if (role === 'manager') {
      return [
        'Hôm nay phòng tôi có ai đi muộn không?',
        'Có đơn nghỉ phép nào đang chờ duyệt?',
        'Báo cáo số ngày phép cá nhân của tôi?',
        'Hôm nay tôi đã chấm công vào ca chưa?',
      ];
    }
    return [
      'Toàn công ty có bao nhiêu nhân sự, tỷ lệ khuôn mặt?',
      'Hôm nay có bao nhiêu người đi làm đúng giờ?',
      'Có bao nhiêu đơn xin nghỉ phép đang chờ xử lý?',
      'Số ngày phép và chấm công cá nhân của tôi?',
    ];
  };

  const updateActiveSession = (updater: (msgs: ChatMessage[]) => ChatMessage[], titleCandidate?: string) => {
    const targetId = activeSession?.id;
    if (!targetId) return;
    setSessions((prev) => {
      const updated = prev.map((s) => {
        if (s.id !== targetId) return s;
        const nextMsgs = updater(s.messages);
        const hasUserAlready = s.messages.some((m) => m.role === 'user');
        const nextTitle =
          !hasUserAlready && titleCandidate
            ? titleCandidate.length > 42
              ? titleCandidate.slice(0, 42) + '...'
              : titleCandidate
            : s.title;
        return {
          ...s,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages: nextMsgs,
        };
      });
      // Đưa cuộc trò chuyện vừa cập nhật lên đầu danh sách lịch sử
      const curr = updated.find((s) => s.id === targetId);
      if (!curr) return updated;
      return [curr, ...updated.filter((s) => s.id !== targetId)];
    });
  };

  const handleSend = async (questionText?: string) => {
    const q = (questionText || input).trim();
    if (!q || loading || !activeSession) return;

    const userMsg: ChatMessage = {
      id: 'u-' + Date.now(),
      role: 'user',
      text: q,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    updateActiveSession((prev) => [...prev, userMsg], q);
    setShowHistory(false);
    setInput('');
    setLoading(true);

    try {
      const res = await askAIAgent({ question: q });
      const botMsg: ChatMessage = {
        id: 'b-' + Date.now(),
        role: 'assistant',
        text: res.answer || 'Xin lỗi, tôi chưa tìm thấy thông tin phù hợp.',
        time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      };
      updateActiveSession((prev) => [...prev, botMsg]);
    } catch {
      updateActiveSession((prev) => [
        ...prev,
        {
          id: 'err-' + Date.now(),
          role: 'assistant',
          text: 'Xin lỗi, hiện tại hệ thống AI đang bận. Vui lòng thử lại sau giây lát!',
          time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  // Tạo cuộc trò chuyện mới (lưu lại cuộc cũ trong lịch sử)
  const handleNewChat = () => {
    if (activeSession && activeSession.messages.some((m) => m.role === 'user')) {
      const fresh = makeEmptySession();
      setSessions((prev) => [fresh, ...prev]);
      setActiveSessionId(fresh.id);
    } else if (activeSession) {
      updateActiveSession(() => [makeInitialMessage()]);
    }
    setShowHistory(false);
  };

  // Xóa một cuộc trò chuyện cụ thể
  const handleDeleteSession = (sessionId: string) => {
    if (!window.confirm('Bạn có chắc muốn xóa cuộc trò chuyện này khỏi lịch sử?')) return;
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== sessionId);
      if (remaining.length === 0) {
        const fresh = makeEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === sessionId) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  // Xóa toàn bộ lịch sử trò chuyện của tài khoản hiện tại
  const handleClearAllHistory = () => {
    if (!window.confirm('Bạn có chắc muốn xóa TOÀN BỘ lịch sử trò chuyện với Trợ lý AI?')) return;
    const fresh = makeEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    setShowHistory(false);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  const savedHistorySessions = sessions.filter((s) => s.messages.some((m) => m.role === 'user'));

  return (
    <>
      {/* 1. Nút bong bóng AI nổi ở góc dưới bên phải */}
      {!isOpen && (
        <button
          type="button"
          className="vhr-ai-fab"
          onClick={() => setIsOpen(true)}
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 9998,
            border: 'none',
            borderRadius: '50px',
            padding: '10px 18px 10px 14px',
            background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
            color: '#ffffff',
            boxShadow: '0 8px 24px rgba(37, 99, 235, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            cursor: 'pointer',
            transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            outline: 'none',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-3px) scale(1.03)';
            e.currentTarget.style.boxShadow = '0 12px 28px rgba(37, 99, 235, 0.55)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'translateY(0) scale(1)';
            e.currentTarget.style.boxShadow = '0 8px 24px rgba(37, 99, 235, 0.45)';
          }}
          title="Mở Chat AI hỗ trợ nhân sự"
        >
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              backgroundColor: 'rgba(255, 255, 255, 0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Bot size={20} color="#ffffff" />
          </div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.3px', display: 'flex', alignItems: 'center', gap: 5 }}>
              Chat AI <Sparkles size={13} color="#fde047" />
            </div>
            <div className="vhr-ai-fab-sub" style={{ fontSize: 11, opacity: 0.9, fontWeight: 500 }}>Hỏi đáp & hỗ trợ nhân sự</div>
          </div>
        </button>
      )}

      {/* 2. Khung chat nổi (Floating Chat Panel) */}
      {isOpen && (
        <div
          className="vhr-ai-panel"
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 9999,
            width: isExpanded ? 520 : 380,
            maxWidth: '92vw',
            height: isExpanded ? 640 : 530,
            maxHeight: '88vh',
            background: '#ffffff',
            borderRadius: 16,
            boxShadow: '0 12px 36px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0, 0, 0, 0.05)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            transition: 'all 0.2s ease',
            fontFamily: 'inherit',
          }}
        >
          {/* Header thanh lịch */}
          <div
            style={{
              padding: '14px 16px',
              background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: 'rgba(255, 255, 255, 0.18)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Bot size={20} color="#ffffff" />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                  Trợ lý Chat AI
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      background: 'rgba(255, 255, 255, 0.25)',
                      padding: '1px 6px',
                      borderRadius: 4,
                      textTransform: 'uppercase',
                    }}
                  >
                    {role}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, opacity: 0.9 }}>
                  {user?.name} · {roleLabel}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                title="Lịch sử trò chuyện"
                style={{
                  background: showHistory ? 'rgba(255, 255, 255, 0.22)' : 'none',
                  border: 'none',
                  color: '#ffffff',
                  opacity: 0.9,
                  cursor: 'pointer',
                  padding: '4px 6px',
                  borderRadius: 6,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                <History size={15} />
                {savedHistorySessions.length > 0 && <span>{savedHistorySessions.length}</span>}
              </button>
              <button
                type="button"
                onClick={handleNewChat}
                title="Cuộc trò chuyện mới"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ffffff',
                  opacity: 0.85,
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: 4,
                }}
              >
                <RotateCcw size={15} />
              </button>
              {activeSession && activeSession.messages.some((m) => m.role === 'user') && !showHistory && (
                <button
                  type="button"
                  onClick={() => handleDeleteSession(activeSession.id)}
                  title="Xóa đoạn chat hiện tại"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#fecaca',
                    opacity: 0.9,
                    cursor: 'pointer',
                    padding: 4,
                    borderRadius: 4,
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                title={isExpanded ? 'Thu nhỏ' : 'Mở rộng'}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ffffff',
                  opacity: 0.8,
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: 4,
                }}
              >
                {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Đóng chat"
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#ffffff',
                  opacity: 0.8,
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: 4,
                }}
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Danh sách câu hỏi gợi ý nhanh */}
          <div
            style={{
              padding: '8px 12px',
              background: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              gap: 6,
              overflowX: 'auto',
              whiteSpace: 'nowrap',
            }}
          >
            {getSuggestions().map((sug, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleSend(sug)}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 14,
                  padding: '4px 10px',
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: '#334155',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#eff6ff';
                  e.currentTarget.style.borderColor = '#93c5fd';
                  e.currentTarget.style.color = '#1d4ed8';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#ffffff';
                  e.currentTarget.style.borderColor = '#cbd5e1';
                  e.currentTarget.style.color = '#334155';
                }}
              >
                <Sparkles size={11} color="#2563eb" /> {sug}
              </button>
            ))}
          </div>

          {/* Khu vực Lịch sử trò chuyện */}
          {showHistory ? (
            <div
              style={{
                flex: 1,
                padding: '12px 14px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                background: '#f8fafc',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    background: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 600,
                    color: '#334155',
                    cursor: 'pointer',
                  }}
                >
                  <ChevronLeft size={14} /> Quay lại chat
                </button>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={handleNewChat}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: 8,
                      padding: '5px 10px',
                      fontSize: 12,
                      fontWeight: 600,
                      color: '#1d4ed8',
                      cursor: 'pointer',
                    }}
                  >
                    <MessageSquarePlus size={14} /> Mới
                  </button>
                  {savedHistorySessions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllHistory}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: 8,
                        padding: '5px 10px',
                        fontSize: 12,
                        fontWeight: 600,
                        color: '#dc2626',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={13} /> Xóa tất cả
                    </button>
                  )}
                </div>
              </div>

              <div style={{ fontSize: 12, fontWeight: 700, color: '#475569', marginTop: 2 }}>
                Lịch sử trò chuyện ({savedHistorySessions.length})
              </div>

              {savedHistorySessions.length === 0 ? (
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px dashed #cbd5e1',
                    borderRadius: 10,
                    padding: '28px 16px',
                    textAlign: 'center',
                    color: '#64748b',
                    fontSize: 12.5,
                  }}
                >
                  Chưa có cuộc trò chuyện nào được lưu.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {savedHistorySessions.map((sess) => {
                    const isActive = sess.id === activeSessionId;
                    const msgCount = sess.messages.filter((m) => m.role === 'user').length;
                    return (
                      <div
                        key={sess.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: isActive ? '#eff6ff' : '#ffffff',
                          border: `1px solid ${isActive ? '#93c5fd' : '#e2e8f0'}`,
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setActiveSessionId(sess.id);
                          setShowHistory(false);
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: isActive ? '#1d4ed8' : '#0f172a',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {sess.title}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {msgCount} câu hỏi · {new Date(sess.updatedAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="Xóa cuộc trò chuyện này"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSession(sess.id);
                          }}
                          style={{
                            background: '#fef2f2',
                            border: '1px solid #fecaca',
                            color: '#dc2626',
                            borderRadius: 6,
                            padding: '5px 7px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Nội dung hội thoại */}
              <div
                style={{
                  flex: 1,
                  padding: '14px 16px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  background: '#fdfdfd',
                }}
              >
                {messages.map((m) => {
                  const isUser = m.role === 'user';
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        flexDirection: isUser ? 'row-reverse' : 'row',
                        alignItems: 'flex-start',
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: '50%',
                          backgroundColor: isUser ? '#2563eb' : '#eff6ff',
                          border: `1px solid ${isUser ? '#1d4ed8' : '#bfdbfe'}`,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      >
                        {isUser ? <User size={15} color="#ffffff" /> : <Bot size={15} color="#2563eb" />}
                      </div>

                      <div
                        style={{
                          maxWidth: '82%',
                          padding: '10px 14px',
                          borderRadius: 12,
                          fontSize: 13,
                          lineHeight: 1.5,
                          background: isUser ? '#2563eb' : '#f1f5f9',
                          color: isUser ? '#ffffff' : '#0f172a',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        {isUser ? m.text : renderCleanMessageText(m.text)}
                        <div
                          style={{
                            fontSize: 10,
                            opacity: 0.7,
                            textAlign: isUser ? 'right' : 'left',
                            marginTop: 4,
                          }}
                        >
                          {m.time}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {loading && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        backgroundColor: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Bot size={15} color="#2563eb" />
                    </div>
                    <div
                      style={{
                        padding: '8px 12px',
                        borderRadius: 12,
                        background: '#f1f5f9',
                        fontSize: 12.5,
                        color: '#64748b',
                        fontStyle: 'italic',
                      }}
                    >
                      AI đang tra cứu dữ liệu nhân sự của bạn...
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Khung nhập câu hỏi */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                style={{
                  padding: '10px 12px',
                  borderTop: '1px solid #e2e8f0',
                  background: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  placeholder={`Hỏi AI theo quyền hạn ${roleLabel}...`}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '9px 12px',
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    fontSize: 13,
                    outline: 'none',
                  }}
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  style={{
                    backgroundColor: input.trim() && !loading ? '#2563eb' : '#94a3b8',
                    border: 'none',
                    color: '#ffffff',
                    borderRadius: 8,
                    padding: '9px 14px',
                    cursor: input.trim() && !loading ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'background-color 0.15s ease',
                  }}
                >
                  <Send size={15} />
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </>
  );
}
