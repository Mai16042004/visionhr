import React, { useState, useRef, useEffect } from 'react';
import {
  Bot,
  X,
  Send,
  Sparkles,
  Minimize2,
  Maximize2,
  RotateCcw,
  User,
  ShieldCheck,
  ChevronDown,
} from 'lucide-react';
import { askAIAgent } from '../../services/aiApi';
import { useAuthStore } from '../../store/authStore';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  time: string;
}

export default function FloatingAIAssistant() {
  const { user } = useAuthStore();
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const role = user?.role || 'employee';
  const roleLabel =
    role === 'admin'
      ? 'Quản trị viên'
      : role === 'hr'
        ? 'Nhân sự (HR)'
        : role === 'manager'
          ? 'Trưởng phòng / Quản lý'
          : 'Nhân viên';

  // Lời chào mở đầu cá nhân hóa theo chức vụ
  const initialGreeting = `Xin chào ${user?.name || 'bạn'}! Tôi là **Trợ lý Chat AI**, luôn sẵn sàng hỗ trợ giải đáp thắc mắc về chấm công, nghỉ phép, hợp đồng và chế độ của bạn.`;

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init-1',
      role: 'assistant',
      text: initialGreeting,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // Cuộn xuống tin nhắn mới nhất
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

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

  const handleSend = async (questionText?: string) => {
    const q = (questionText || input).trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: 'u-' + Date.now(),
      role: 'user',
      text: q,
      time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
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
      setMessages((prev) => [...prev, botMsg]);
    } catch (err: any) {
      setMessages((prev) => [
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

  const handleResetChat = () => {
    setMessages([
      {
        id: 'init-' + Date.now(),
        role: 'assistant',
        text: initialGreeting,
        time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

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
                onClick={handleResetChat}
                title="Làm mới đoạn chat"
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
                <RotateCcw size={15} />
              </button>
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
                    {m.text}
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
        </div>
      )}
    </>
  );
}
