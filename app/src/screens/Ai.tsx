export function AiScreen() {
  return (
    <div className="card">
      <h2>Phát hiện nội dung do AI tạo</h2>
      <p>
        Tab này thuộc giai đoạn 5 của kế hoạch. Tôi sẽ chạy thử mô hình trên máy với bộ mẫu tiếng Việt (văn người viết và văn AI) trước, rồi mới quyết có phát hành
        tab này hay không.
      </p>
      <p className="muted small">
        Lưu ý chung: không công cụ nào phát hiện văn AI chắc chắn. Kết quả chỉ là xác suất, không dùng làm bằng chứng. Văn bản tiếng Việt, văn hành chính, y khoa và văn
        ngắn dưới khoảng 300 từ dễ bị chấm sai.
      </p>
    </div>
  );
}
